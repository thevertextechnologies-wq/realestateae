/** What a password needs. The screens show it while typing, the API decides. */
const WORDS = ["password", "passwort", "qwerty", "qwertyuiop", "asdfgh", "welcome", "admin", "administrator", "letmein", "iloveyou", "dubai", "abudhabi", "emirates", "pakistan", "india", "realestate", "property", "broker", "agent", "manager", "owner", "test", "changeme", "secret", "login", "user", "bismillah"];
const ROWS = ["abcdefghijklmnopqrstuvwxyz", "01234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

function easy(password: string) {
  const low = password.toLowerCase(), letters = low.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replaceAll("@", "a").replaceAll("0", "o").replaceAll("$", "s").replace(/[^\p{L}]/gu, "");
  if (WORDS.includes(letters) || WORDS.includes(low.replace(/[^\p{L}]/gu, "")) || /(.)\1{3}/u.test(low)) return true;
  // Five in a row on the keyboard or in the alphabet, also backwards.
  return ROWS.some((row) => [row, [...row].reverse().join("")].some((r) => [...r].some((_, i) => i + 5 <= r.length && low.includes(r.slice(i, i + 5)))));
}
export const passwordRules: { text: string; ok: (password: string) => boolean }[] = [
  { text: "At least 10 characters", ok: (p) => p.length >= 10 },
  // Arabic, Urdu and others have no capitals.
  { text: "A small and a capital letter", ok: (p) => (/\p{Ll}/u.test(p) && /\p{Lu}/u.test(p)) || /\p{Lo}/u.test(p) },
  { text: "A number", ok: (p) => /\d/.test(p) },
  { text: "A sign, such as ! ? @ # -", ok: (p) => /[^\p{L}\p{M}\p{N}\s]/u.test(p) },
  { text: "Not easy to guess, such as 12345 or Password", ok: (p) => p.length > 0 && !easy(p) },
];
/** Whether the password has the person's own name or email in it. */
export const isPersonal = (password: string, name: string, email: string) => {
  const low = password.toLowerCase();
  return [...name.toLowerCase().split(/\s+/), ...email.toLowerCase().split("@")[0].split(/[._+-]/)].some((part) => part.length >= 4 && low.includes(part));
};
