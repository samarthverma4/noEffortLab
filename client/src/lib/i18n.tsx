import { createContext, useContext, useState, type ReactNode } from "react";

// Builder UI in English or Hindi. Agents speak whatever languages they are configured for.
const STRINGS = {
  en: {
    tagline: "Voice assistants for every business in Bharat",
    myAssistants: "My assistants",
    newAssistant: "New assistant",
    heroTitle: "Describe your assistant. Hear it talk in a minute.",
    heroSub: "Write it the way you would explain it to a new receptionist. We build the conversation, pick a voice, and get it ready for your phone line.",
    briefPlaceholder: "A friendly receptionist for my dental clinic who speaks English and Hindi, books appointments, answers cleaning price questions, and transfers to me if a patient is in pain.",
    build: "Build my assistant",
    orTalk: "Or explain it out loud",
    talkToSaathi: "Talk to Saathi",
    saathiHint: "Saathi asks a few questions in Hindi or English and writes it for you.",
    startWith: "Start from a common job",
    tryExample: "Or try one of these",
    building: ["Understanding your business", "Writing the conversation", "Choosing a voice", "Putting it live"],
    tabTalk: "Talk & tweak",
    tabFlow: "Conversation",
    tabSettings: "Settings",
    tabTest: "Readiness test",
    tabShare: "Share & phone",
    tabCalls: "Calls",
    tabCampaigns: "Campaigns",
    startCall: "Start talking",
    endCall: "End call",
    changeIt: "Tell it what to change",
    changePlaceholder: "Make the welcome shorter and warmer",
    apply: "Apply",
    undo: "Undo",
    disclaimer: "Your assistant always says it is an AI.",
    flagged: "Needs your attention",
  },
  hi: {
    tagline: "भारत के हर कारोबार के लिए वॉइस असिस्टेंट",
    myAssistants: "मेरे असिस्टेंट",
    newAssistant: "नया असिस्टेंट",
    heroTitle: "अपना असिस्टेंट बताइए। एक मिनट में उसकी आवाज़ सुनिए।",
    heroSub: "वैसे ही लिखिए जैसे किसी नए रिसेप्शनिस्ट को समझाते। बातचीत, आवाज़ और फ़ोन लाइन की तैयारी हम करेंगे।",
    briefPlaceholder: "मेरे डेंटल क्लिनिक के लिए एक दोस्ताना रिसेप्शनिस्ट जो हिंदी और अंग्रेज़ी बोले, अपॉइंटमेंट बुक करे, सफ़ाई की कीमत बताए, और मरीज़ को दर्द हो तो मुझे कॉल ट्रांसफ़र करे।",
    build: "मेरा असिस्टेंट बनाइए",
    orTalk: "या बोलकर बताइए",
    talkToSaathi: "साथी से बात करें",
    saathiHint: "साथी हिंदी या अंग्रेज़ी में कुछ सवाल पूछेगा और आपके लिए लिख देगा।",
    startWith: "किसी आम काम से शुरू करें",
    tryExample: "या इनमें से कोई आज़माएँ",
    building: ["आपका कारोबार समझ रहे हैं", "बातचीत लिख रहे हैं", "आवाज़ चुन रहे हैं", "लाइव कर रहे हैं"],
    tabTalk: "बात करें और बदलें",
    tabFlow: "बातचीत",
    tabSettings: "सेटिंग्स",
    tabTest: "तैयारी टेस्ट",
    tabShare: "शेयर और फ़ोन",
    tabCalls: "कॉल",
    tabCampaigns: "कैंपेन",
    startCall: "बात शुरू करें",
    endCall: "कॉल खत्म करें",
    changeIt: "बताइए क्या बदलना है",
    changePlaceholder: "स्वागत छोटा और गर्मजोशी भरा करो",
    apply: "लागू करें",
    undo: "पहले जैसा करें",
    disclaimer: "आपका असिस्टेंट हमेशा बताता है कि वह AI है।",
    flagged: "आपको देखना चाहिए",
  },
} as const;

export type Lang = keyof typeof STRINGS;
type Dict = { [K in keyof (typeof STRINGS)["en"]]: (typeof STRINGS)["en"][K] extends readonly string[] ? readonly string[] : string };

const Ctx = createContext<{ lang: Lang; t: Dict; setLang: (l: Lang) => void }>({ lang: "en", t: STRINGS.en as Dict, setLang: () => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      return (localStorage.getItem("vf_lang") as Lang) || "en";
    } catch {
      return "en";
    }
  });
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("vf_lang", l);
    } catch {
      // private mode: language just won't persist
    }
    document.documentElement.lang = l;
  };
  return <Ctx.Provider value={{ lang, t: STRINGS[lang] as Dict, setLang }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
