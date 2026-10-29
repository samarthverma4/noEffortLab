// ElevenAgents language codes. Indian languages first: they are the point of this product.
export const LANGUAGES: { code: string; name: string; native: string; indian: boolean }[] = [
  { code: "en", name: "English", native: "English", indian: true },
  { code: "hi", name: "Hindi", native: "हिन्दी", indian: true },
  { code: "ta", name: "Tamil", native: "தமிழ்", indian: true },
  { code: "te", name: "Telugu", native: "తెలుగు", indian: true },
  { code: "bn", name: "Bengali", native: "বাংলা", indian: true },
  { code: "mr", name: "Marathi", native: "मराठी", indian: true },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", indian: true },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", indian: true },
  { code: "ml", name: "Malayalam", native: "മലയാളം", indian: true },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", indian: true },
  { code: "ur", name: "Urdu", native: "اردو", indian: true },
  { code: "es", name: "Spanish", native: "Español", indian: false },
  { code: "fr", name: "French", native: "Français", indian: false },
  { code: "de", name: "German", native: "Deutsch", indian: false },
  { code: "ar", name: "Arabic", native: "العربية", indian: false },
  { code: "pt", name: "Portuguese", native: "Português", indian: false },
  { code: "ja", name: "Japanese", native: "日本語", indian: false },
  { code: "zh", name: "Chinese", native: "中文", indian: false },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia", indian: false },
];

export const langName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;
export const MULTILINGUAL_MODELS = new Set(["eleven_flash_v2_5", "eleven_v4_turbo", "eleven_v4", "eleven_multilingual_v2"]);
