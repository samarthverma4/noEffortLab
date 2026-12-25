import { draftFromBrief, type LlmDraft } from "./builder.js";
import { env } from "./env.js";
import { canSpeak, inScript, isEnglish, pickBulbul, SARVAM_VOICES, translate } from "./sarvam.js";
import type { AgentConfig } from "./schema.js";

// The welcome line in every language an agent speaks, written by Sarvam Translate.
// Translation is a help, never a gate: when it fails, the agent keeps the lines it had.

const genderOf = (speaker?: string) => SARVAM_VOICES.find((v) => v.id === speaker)?.gender ?? "female";

async function lines(text: string, from: string, to: string[], gender: string): Promise<Record<string, string>> {
  const done = await Promise.all(
    to.map(async (l) => {
      try {
        return [l, await translate(text, from, l, gender)] as const;
      } catch (e) {
        console.warn(`Welcome line in ${l} not translated:`, e instanceof Error ? e.message : e);
        return null;
      }
    }),
  );
  return Object.fromEntries(done.filter((x) => x !== null));
}

// 105B tends to write the main line in English or romanised Hindi whatever the first language is,
// and adds lines for languages the agent does not have.
export async function draftWelcomes(d: LlmDraft): Promise<LlmDraft> {
  const [first, ...rest] = d.languages.filter(canSpeak);
  if (!env.sarvamKey || !first) return d;
  const own = Object.fromEntries(d.welcomeTranslations.map((t) => [t.language, t.message]));
  const english = isEnglish(d.welcomeMessage);
  const keep = first === "en" ? english : inScript(d.welcomeMessage, first);
  const to = (keep ? rest : [first, ...rest]).filter((l) => l !== "en" || !english);
  if (english) own.en = d.welcomeMessage;
  const made = await lines(d.welcomeMessage, first, to, genderOf(pickBulbul(d.voiceStyle.gender, d.languages).sarvam));
  return {
    ...d,
    welcomeMessage: made[first]?.slice(0, 400) ?? d.welcomeMessage,
    welcomeTranslations: rest.flatMap((language) => {
      const message = made[language] ?? own[language];
      return message ? [{ language, message }] : [];
    }),
  };
}

export const designAgent = async (brief: string) => draftWelcomes(await draftFromBrief(brief));

// Keeps the lines in step with an edit. A line the owner wrote in the same save, or left blank, is theirs.
export async function savedWelcomes(next: AgentConfig, prev: AgentConfig): Promise<AgentConfig> {
  if (!env.sarvamKey) return next;
  let { welcomeMessage } = next;
  const all = { ...next.welcomeTranslations };
  const [first, ...rest] = next.languages;
  const old = prev.languages[0];
  const gender = genderOf(next.voice.sarvam);

  if (first !== old && welcomeMessage === prev.welcomeMessage) {
    const line = all[first] || (canSpeak(first) && canSpeak(old) ? (await lines(welcomeMessage, old, [first], gender))[first] : "");
    if (line) {
      if (rest.includes(old)) all[old] = welcomeMessage;
      delete all[first];
      welcomeMessage = line.slice(0, 400);
    }
  }
  const reworded = next.welcomeMessage !== prev.welcomeMessage;
  const due = rest.filter((l) => canSpeak(l) && (all[l] ? reworded && all[l] === prev.welcomeTranslations[l] : !prev.languages.includes(l)));
  if (due.length && canSpeak(first)) Object.assign(all, await lines(welcomeMessage, first, due, gender));
  return { ...next, welcomeMessage, welcomeTranslations: all };
}
