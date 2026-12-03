import { normalizePaymentPreferences, paymentPreferencePrefix } from "./payment-reminders.mjs";

const idPattern = /^[a-zA-Z0-9_-]{1,120}$/;
const tokenPattern = /^[a-f0-9]{64}$/;
const deviceKey = (home, device) => 'household-device:' + home + ':' + device;
const insurancePrefix = home => 'insurance:v1:' + home + ':';

function validId(value) {
  return typeof value === 'string' && idPattern.test(value);
}

function normalizeInsurance(value, kind) {
  if (!value || !Number.isFinite(value.amount) || value.amount < 0 ||
      ![1, 3, 6, 12].includes(value.interval)) return null;
  const name = typeof value.name === 'string' ? value.name.trim().slice(0, 80) : '';
  if (kind === 'other' && !name) return null;
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(value.dueDate || '') ? value.dueDate : '';
  const provider = typeof value.provider === 'string' ? value.provider.trim().slice(0, 80) : '';
  const holder = typeof value.holder === 'string' ? value.holder.trim().slice(0, 80) : '';
  return {name, provider, holder, amount: value.amount, interval: value.interval, dueDate};
}

export async function householdDeviceRequest({route, input, bearer, kv, compare, hash, secret, reply, testPush}) {
  const { household, deviceId } = input;
  if (!validId(household) || !validId(deviceId)) return reply({error:'Ungültiges Gerät oder Haushalt'}, 400);
  const key = deviceKey(household, deviceId);

  if (route === '/household/link') {
    if (!await compare(bearer, secret)) return reply({error:'Push-Zugangscode falsch'}, 401);
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    await kv.put(key, await hash(token));
    return reply({token});
  }

  if (!tokenPattern.test(bearer) || !await compare(await hash(bearer), await kv.get(key))) {
    return reply({error:'Gerät bitte erneut mit dem Haushalt verbinden'}, 401);
  }

  const registrationKey = 'push:' + household + ':' + deviceId;
  const preferencesKey = paymentPreferencePrefix(household) + deviceId;
  if (route === '/household/push/status') {
    const [registration, preferences] = await Promise.all([
      kv.get(registrationKey,'json'), kv.get(preferencesKey,'json')
    ]);
    return reply({registered:!!registration?.token, preferences:normalizePaymentPreferences(preferences)});
  }
  if (route === '/household/push/preferences') {
    const preferences = normalizePaymentPreferences(input.preferences);
    await kv.put(preferencesKey,JSON.stringify(preferences),{metadata:preferences});
    return reply({preferences});
  }
  if (route === '/household/push/test') {
    const cooldown = 'push-test:' + household + ':' + deviceId;
    if (await kv.get(cooldown)) return reply({error:'Bitte vor dem nächsten Test eine Minute warten.'},429);
    const registration = await kv.get(registrationKey,'json');
    if (!registration?.token) return reply({error:'Dieses Gerät bitte zuerst für Push anmelden.'},409);
    await kv.put(cooldown,'1',{expirationTtl:60});
    const sent = await testPush(registrationKey,registration.token);
    if (!sent) return reply({error:'Push-Registrierung abgelaufen. Bitte dieses Gerät erneut anmelden.'},409);
    return reply({ok:true});
  }
  if (route === '/household/push/register') {
    if (typeof input.token !== 'string' || input.token.length < 30 || input.token.length > 4096) {
      return reply({error:'Ungültiger FCM-Token'}, 400);
    }
    await kv.put(registrationKey, JSON.stringify({token:input.token, added:new Date().toISOString()}));
    return reply({ok:true,preferences:normalizePaymentPreferences(await kv.get(preferencesKey,'json'))});
  }
  if (route === '/household/push/unregister') {
    await kv.delete('push:' + household + ':' + deviceId);
    return reply({ok:true});
  }

  const prefix = insurancePrefix(household);
  if (route === '/household/insurance/list') {
    const cars = Object.create(null);
    const other = [];
    let cursor;
    do {
      const result = await kv.list({prefix, cursor, limit:1000});
      for (const {name, metadata} of result.keys) {
        if (!metadata?.contract) continue;
        const [kind, id] = name.slice(prefix.length).split(':');
        if (kind === 'car') cars[id] = metadata.contract;
        if (kind === 'other') other.push({...metadata.contract, id});
      }
      cursor = result.list_complete ? undefined : result.cursor;
    } while (cursor);
    return reply({cars, other});
  }
  if (route !== '/household/insurance/write') return reply({error:'Unbekannte Aktion'}, 404);

  const { kind, id, operation } = input;
  if (!['car','other'].includes(kind) || !validId(id) || !['save','delete','import'].includes(operation)) {
    return reply({error:'Ungültiger Versicherungsdatensatz'}, 400);
  }
  const recordKey = prefix + kind + ':' + id;
  if (operation === 'delete') {
    // A tombstone prevents old device backups from silently re-adding a deletion.
    await kv.put(recordKey, 'deleted', {metadata:{deleted:true}});
    return reply({ok:true});
  }
  const contract = normalizeInsurance(input.contract, kind);
  if (!contract) return reply({error:'Versicherungsdaten prüfen'}, 400);
  if (operation === 'import' && await kv.get(recordKey) !== null) return reply({ok:true, imported:false});
  await kv.put(recordKey, 'active', {metadata:{contract}});
  return reply({ok:true, imported:operation === 'import'});
}
