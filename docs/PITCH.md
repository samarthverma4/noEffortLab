# Pitch deck outline (7 slides) and demo video script

## Deck

1. **Every missed call is a lost patient.** Meera's clinic, one receptionist, phones ringing during procedures. India has crores of small businesses that run on phone calls; almost none can build a voice agent.
2. **The gap is not the AI models.** It is trust and assembly: speech, LLM, voice, telephony, knowledge, testing, compliance. Builders today are made for developers.
3. **VoiceForge Bharat: describe it, hear it, ship it.** Type or speak your assistant (Saathi interview in Hindi/English), talk to it in a minute, change it by chatting, publish to web and phone.
4. **Readiness before real callers.** Six synthetic Indian callers stress-test the agent on ElevenLabs' simulation API; a readiness score and one-click fixes. Screenshot: 74% → fix → 92%.
5. **Built for Bharat.** 10 Indian languages with mid-call switching and Hinglish mode, Hindi builder UI, industry compliance packs (TRAI calling hours, RBI fair practices, DPDP), Exotel +91 numbers, consent-verified brand voices.
6. **How it works.** MERN app orchestrating ElevenAgents (tools, KB/RAG, evaluation, simulation, batch calling, telephony, webhooks), TTS Flash/v4, Scribe, voice library and cloning. Claude designs and grades; ElevenLabs talks.
7. **Impact and roadmap.** Clinics, colleges, NGOs, farmer helplines (Kisan Sahayak demo). Next: WhatsApp follow-ups, Google Calendar, UPI payment links, more regional voices, per-minute pricing for SMBs.

## Demo video (3:30)

| Time | Show | Say |
|---|---|---|
| 0:00 | Create page, Hindi toggle | "Meera runs a dental clinic in Pune. She is not technical." |
| 0:15 | Talk to Saathi, answer 4 questions in Hinglish | "She doesn't even type. Saathi interviews her." |
| 0:50 | Build progress → Studio | "A minute later the assistant is live on ElevenLabs." |
| 1:00 | Start talking; ask for a cleaning price; interrupt it | "Live transcript, response time per turn, and it stops when I cut in." |
| 1:30 | Chat: "Make the welcome shorter and warmer"; call again | "Changes go live instantly. Undo is one click." |
| 1:50 | Settings → Knowledge: upload price list; Voice: preview two voices | "It now answers only from her price list." |
| 2:10 | Readiness test → 74% → Fix it → test again | "Six pretend callers. The patient in pain wasn't transferred fast enough. One click fixes it." |
| 2:40 | Share & phone: widget code, call me on the phone | "Same assistant on her website and her phone number." |
| 3:00 | Calls: metrics, flagged call, booking | "Next morning: transcripts, bookings, and the one call she should look at." |
| 3:20 | Kisan Sahayak in Hindi, 10 seconds | "Same builder, a farmer helpline in Hindi." |

## Live demo checklist

- [ ] `.env` on the deployed app has ElevenLabs + Anthropic keys, `APP_URL` is the public URL, `/api/status` all green.
- [ ] Pre-build both showcase agents (Meera clinic, Kisan Sahayak) and run one readiness test each beforehand.
- [ ] Phone number connected and tested 1 hour before; fallback: "Simulate a phone call".
- [ ] Wired headset mic; browser mic permission granted on the demo laptop.
- [ ] Recorded backup video on the laptop in case venue Wi-Fi fails; "Try a sample clinic assistant" works even without API keys.
