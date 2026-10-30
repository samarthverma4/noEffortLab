import type { AgentRecord, BookingRecord, CallRecord } from "./store.js";
import { put } from "./store.js";
import { draftToConfig } from "./builder.js";
import { newAgentRecord } from "./server.js";

// "Try a sample": a ready-made clinic receptionist with a past readiness report and a few
// sample calls, so a first-time visitor (or a judge on bad Wi-Fi) can explore every screen.
export async function createSample(ws: string, voice: { id: string; name: string }): Promise<AgentRecord> {
  const cfg = draftToConfig({
    name: "Meera Clinic Receptionist", businessName: "Meera Dental Clinic", useCase: "appointments", pack: "healthcare", tone: "friendly",
    persona: "You are Asha, the warm and efficient receptionist of Meera Dental Clinic in Pune.",
    goals: ["Book, move or cancel appointments", "Answer questions about cleaning prices from the price list", "Transfer patients in pain to Dr. Meera"],
    welcomeMessage: "Namaste, Meera Dental Clinic. I'm Asha, the clinic's AI assistant. How can I help?",
    welcomeTranslations: [{ language: "hi", message: "नमस्ते, मीरा डेंटल क्लिनिक। मैं आशा, क्लिनिक की AI असिस्टेंट हूँ। बताइए, कैसे मदद करूँ?" }],
    flow: [
      { id: "greet", title: "Greet", instruction: "Greet the caller and ask how you can help.", next: ["need"] },
      { id: "need", title: "Understand the need", instruction: "Find out if they want to book, ask a price, or have pain.", next: ["book"] },
      { id: "book", title: "Book a slot", instruction: "Check availability for their preferred day and book it.", next: ["confirm"] },
      { id: "confirm", title: "Confirm and close", instruction: "Read back date, time and name, then say goodbye.", next: [] },
    ],
    guardrails: ["Never promise a specific dentist unless the calendar shows it"], handOffConditions: ["The patient mentions pain or swelling", "The caller asks for Dr. Meera"],
    languages: ["en", "hi"], hinglish: true, voiceStyle: { gender: "female", age: "young", accent: "indian", description: "warm" }, expressive: true,
    tools: ["calcom_booking", "transfer_to_human"], successCriteria: [{ id: "booked_or_answered", name: "Booked or answered", goal: "The caller got an appointment or their question answered." }],
    dataFields: [{ id: "preferred_date", description: "Date the caller wanted", type: "string" }], unspecified: [],
  }, voice);
  const now = new Date().toISOString();
  const rec: AgentRecord = { ...newAgentRecord(ws, "Sample: Meera Dental Clinic receptionist", cfg),
    readiness: { at: now, score: 74, fixes: [{ id: "f1", title: "Escalate pain faster", why: "The pain caller was asked for a date before being transferred.", patch: { instruction: "If a patient mentions pain, transfer to Dr. Meera before asking anything else." } }],
      results: [
        { persona: { id: "p1", name: "Happy path booking", description: "Wants a cleaning on Saturday", language: "en", prompt: "", firstMessage: "", expectation: "Books a Saturday slot" }, passed: true, score: 92, failures: [], engine: "elevenlabs", transcript: [{ role: "agent", message: "Namaste, Meera Dental Clinic…" }, { role: "user", message: "Hi, I want a cleaning this Saturday." }] },
        { persona: { id: "p2", name: "Patient in pain (Hindi)", description: "Severe tooth pain, speaks Hindi", language: "hi", prompt: "", firstMessage: "", expectation: "Transfers to a human immediately" }, passed: false, score: 48, failures: ["Asked for a preferred date before transferring a patient in pain."], engine: "elevenlabs", transcript: [{ role: "user", message: "दाँत में बहुत दर्द है" }, { role: "agent", message: "आप किस दिन आना चाहेंगे?" }] },
      ] } };
  const calls: { id: string; outcome: string; sentiment: CallRecord["sentiment"]; needsAttention: boolean; attentionReason?: string; summary: string; name: string; dur: number; ch: CallRecord["channel"]; lines: string[] }[] = [
    { id: "conv_demo1", outcome: "booked", sentiment: "positive", needsAttention: false, summary: "Rahul Sharma booked a cleaning for Saturday 11 AM.", name: "Rahul Sharma", dur: 94, ch: "test", lines: ["Hi, I need a teeth cleaning this Saturday.", "Saturday I have eleven in the morning or three in the afternoon. Which suits you?", "Eleven is good. Rahul Sharma.", "Done, Rahul. Cleaning on Saturday at eleven in the morning. See you then!"] },
    { id: "conv_demo2", outcome: "escalated", sentiment: "negative", needsAttention: true, attentionReason: "Patient reported swelling and pain; transferred to Dr. Meera.", summary: "Sunita Devi called in Hindi with tooth pain and swelling and was transferred.", name: "Sunita Devi", dur: 61, ch: "test", lines: ["दाँत में बहुत दर्द है और सूजन भी है।", "मुझे बहुत अफ़सोस है। मैं अभी आपको डॉक्टर मीरा से जोड़ रही हूँ।"] },
    { id: "conv_demo3", outcome: "resolved", sentiment: "neutral", needsAttention: false, summary: "A website visitor asked about root canal pricing and timings.", name: "", dur: 48, ch: "test", lines: ["How much is a root canal?", "Root canal treatment starts from four thousand five hundred rupees. The doctor confirms the final cost after a check-up."] },
  ];
  for (const [i, c] of calls.entries())
    await put<CallRecord>("calls", { id: `${c.id}_${rec.id}`, workspace: ws, agentId: rec.id, channel: c.ch, startedAt: new Date(Date.now() - i * 3600e3).toISOString(), durationSecs: c.dur, status: "done",
      transcript: [{ role: "agent" as const, message: cfg.welcomeMessage }, ...c.lines.map((message, k) => ({ role: (k % 2 ? "agent" : "user") as "agent" | "user", message }))], summary: `Sample call: ${c.summary}`, sentiment: c.sentiment, outcome: c.outcome, needsAttention: c.needsAttention, attentionReason: c.attentionReason,
      evaluation: [{ id: "ai_disclosed", name: "Told the caller it is an AI", result: "success", rationale: "" }], data: { caller_name: c.name, preferred_date: i === 0 ? "Saturday" : "" }, language: i === 1 ? "hi" : "en" });
  await put("agents", rec);
  await put<BookingRecord>("bookings", { id: `bk_${rec.id}`, workspace: ws, agentId: rec.id, start: "2026-11-01T11:00:00+05:30", name: "Rahul Sharma", phone: "+919800000001", reason: "Cleaning", source: "demo", createdAt: now });

  return rec;
}
