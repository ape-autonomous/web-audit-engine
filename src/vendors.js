// Request/DOM signatures. Kept as plain data so a client can add their own.
export const VENDORS = [
  { name: "Google Analytics", kind: "tracking", re: /google-analytics\.com|analytics\.google\.com|googletagmanager\.com\/gtag/ },
  { name: "Google Tag Manager", kind: "tag-manager", re: /googletagmanager\.com\/gtm/ },
  { name: "Google Ads", kind: "tracking", re: /doubleclick\.net|googleadservices\.com/ },
  { name: "Meta Pixel", kind: "tracking", re: /connect\.facebook\.net|facebook\.com\/tr/ },
  { name: "TikTok Pixel", kind: "tracking", re: /analytics\.tiktok\.com/ },
  { name: "LinkedIn Insight", kind: "tracking", re: /snap\.licdn\.com|px\.ads\.linkedin\.com/ },
  { name: "Hotjar", kind: "session-replay", re: /hotjar\.(com|io)/ },
  { name: "Microsoft Clarity", kind: "session-replay", re: /clarity\.ms/ },
  { name: "ApexChat", kind: "chat", re: /apexchat\.com/ },
  { name: "Ngage", kind: "chat", re: /ngagelive\.com|ngage(ics)?\.com/ },
  { name: "Intercom", kind: "chat", re: /intercom(cdn)?\.(io|com)/ },
  { name: "Tawk.to", kind: "chat", re: /tawk\.to/ },
  { name: "accessiBe", kind: "a11y-overlay", re: /acsbapp?\.com|accessibe\.com/ },
  { name: "UserWay", kind: "a11y-overlay", re: /userway\.org/ },
  { name: "AudioEye", kind: "a11y-overlay", re: /audioeye\.com/ },
  { name: "FindLaw", kind: "legal-vendor", re: /findlaw\.com/ },
  { name: "Scorpion", kind: "legal-vendor", re: /scorpion\.co\b|scorpionlegal|sa\.scorpion/ },
  { name: "Justia", kind: "legal-vendor", re: /justia\.com|justatic\.com/ },
  { name: "Elementor", kind: "page-builder", re: /\/plugins\/elementor/ },
];
export const matchVendors = (urls) => VENDORS.filter((v) => urls.some((u) => v.re.test(u))).map(({ name, kind }) => ({ name, kind }));