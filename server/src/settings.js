// Postavke aplikacije kao ključ i vrijednost (tablica `settings`).

export async function getSetting(db, key) {
  const { rows } = await db.query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}

/** `null` ili `undefined` briše postavku. */
export async function setSetting(db, key, value) {
  await db.query('DELETE FROM settings WHERE key = $1', [key]);
  if (value !== null && value !== undefined) {
    await db.query('INSERT INTO settings (key, value) VALUES ($1, $2)', [key, String(value)]);
  }
}

/** Postavka spremljena kao JSON; neispravna ili nepostojeća vraća `fallback`. */
export async function getJson(db, key, fallback = null) {
  try {
    return JSON.parse((await getSetting(db, key)) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
