# Tathagata PSC Academy Manage — Android App

management.tathagatapsc.in की WebView app। Website से फ़र्क़ सिर्फ़
इतना है: admission / fees / reminder का SMS इस phone के SIM
से अपने आप जाता है (`SEND_SMS` permission, कोई gateway/recharge नहीं)।

- Package: `in.tathagatapsc.manage`, नाम: Tathagata PSC Academy Manage
- JS bridge: `window.AndroidSms.sendSms(queueId, mobile, message)`,
  `window.AndroidSms.shareText(text)`, `window.AndroidSms.isApp()`;
  जवाब `window.__smsResult(queueId, ok, error)` से website को।
- Website का हिस्सा `src/lib/smsBridge.ts` में है: ऐप खुलने पर
  बाकी (pending) SMS SIM से अपने आप जाते हैं (Settings में स्वतः
  SMS चालू हो तो); ब्राउज़र में Settings → SMS सूची से एक tap में
  SMS भेजा जा सकता है।
- APK बनाना: `bash build_apk.sh` (Gradle नहीं; JDK + Android
  build-tools पहली बार `~/workspace/android-sdk-cache` में download होंगे)।
  Output: `~/workspace/your_files/Tathagata-PSC-Academy-Manage.apk`
- `debug.keystore` से sign होता है — यही keystore रखो, वरना
  नया APK पुराने पर update नहीं होगा (पहले uninstall करना पड़ेगा)।
  Keystore में कोई secret नहीं है (password `android`), फिर भी
  इसे बदलो मत।
