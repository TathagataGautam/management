# पुराना प्रबंधन तंत्र बनाम नया React तंत्र — सुविधा अंतर

मिलान का आधार: पुराना `~/workspace/academy-manage/README.md` (धारा 1–61) और नया
`src/` (React)। स्थिति: **है** = नए में मौजूद, **आंशिक** = कुछ हिस्सा है,
**नहीं** = नए में नहीं है। अधिकार (RLS/भूमिका) इस मिलान में नहीं बदले गए हैं।

## इस हिस्से में जोड़ा गया (19 दिसंबर 2026)

| सुविधा | पुराना संदर्भ | नया |
|---|---|---|
| बैच-वार उपस्थिति खंड, एक बैच खुला, सहेजने पर वही सिमटकर अगला बिना-लगा बैच खुले | धारा 12, 26, 52, 56 | **जोड़ा गया** (`AttendanceView.tsx`) |
| नीचे आज अनुपस्थित सूची + "अभिभावकों को SMS भेजिए" / "Send SMS to parents" बटन, `sms_queue` में `kind='absent_alert'`, `dedupe_key='absent-<student>-<date>'`, मोबाइल पिता/माता/विद्यार्थी क्रम से, छोटा देवनागरी संदेश | धारा 31, 56 | **जोड़ा गया** |
| पुराना बकाया (पिछले महीनों का `amount_due - amount_paid`) दिखाना और जमा रकम में पहले से भरना | धारा 14, 23 | **जोड़ा गया** (`FeesView.tsx`) |
| किस्त (`fee_installments`) सूची + चुने विद्यार्थी की नई किस्त जोड़ना | धारा 36 | **जोड़ा गया** (सूची + जोड़ना; माफ़/बदलना/हटाना/स्मरण बाकी) |
| रसीद में कुल / जमा / बाकी | धारा 13, 14 | **जोड़ा गया** |
| नाम दबाने पर विद्यार्थी प्रोफ़ाइल शीट — जानकारी, बैच/कक्षा चिप, कॉल/WhatsApp, फीस बकाया/जमा, उपस्थिति % | धारा 19, 29, 44, 52, 58 | **जोड़ा गया** (`StudentsView.tsx`) |

## धारा-वार मिलान

| पुराना (README धारा) | नया React | स्थिति / क्या बाकी |
|---|---|---|
| 1. प्रवेश, विद्यार्थी, शिक्षक, बैच, उपस्थिति, फीस (7 तारीख़ + ₹100 विलंब शुल्क), सक्रिय/निष्क्रिय, कचरा/वापसी, पूर्ववत/पुनः, इतिहास, CSV | विद्यार्थी/बैच/उपस्थिति/फीस/स्टाफ/CSV है; पूर्ववत कुछ जगह है, इतिहास Settings में है | आंशिक — पुनः (redo) नहीं; कचरा से वापसी की अलग स्क्रीन नहीं |
| 1.5/5. लाइब्रेरी — सीट नक्शा, सदस्य, ₹500/माह फीस, किताबें, देना/वापसी, विलंब सूची | सीट नक्शा, सदस्य, किताबें, देना/वापसी, विलंब, फीस, सेटिंग है | है (जुर्माना/सदस्य उपस्थिति/लिंक बाकी — धारा 17, 36, 55) |
| 1.6/6. गैर-शिक्षण स्टाफ, वेतन + अग्रिम, वेतन केवल Admin | स्टाफ + वेतन/अग्रिम सूची है | आंशिक — वेतन पर्ची/शीट, भत्ते-कटौती, अग्रिम कटौती नियम बाकी |
| 1.7/7. शिक्षण + गैर-शिक्षण उपस्थिति एक स्क्रीन, एक सहेज, आधा दिन | उपस्थिति में Faculty & Staff खंड है | है (महीने के उपस्थित दिन साथ में नहीं) |
| 1.9/9. Admin सबसे ऊपर, अधिकार Admin दे, बैच-वार अधिकार | भूमिका/अधिकार Settings में, बैच अधिकार डेटा से आते हैं | आंशिक — User/Rights में बैच टिक व लाइब्रेरी/प्रवेश टिक की स्क्रीन जाँच बाकी |
| 10. पासवर्ड भूल गए | प्रवेश स्क्रीन पर है | है |
| 11. हिसाब — सत्र, आय, व्यय, स्थायी खर्चे, बचत, वर्ष तालिका | आय/व्यय/स्थायी खर्चे/सार है | आंशिक — सत्र बदलना व वर्ष-वार तालिका बाकी |
| 12. पेशेवर UI, हिंदी/English, बैच-वार उपस्थिति अधिकार | UI + भाषा बदलना है | आंशिक — बहुत-सी स्क्रीन अभी केवल English हैं; हिंदी पूर्ण नहीं |
| 13. खोजकर चुनना, फीस पहले से भरना, बकायादार, रसीद (छाप/साझा/WhatsApp) | खोज-चयन, पहले से भरना, बकायादार, रसीद है | आंशिक — रसीद छवि/साझा बाकी; बकायादार में आंशिक जमा है |
| 14. Fee Heads, Previous Balance, वेतन पर्ची/शीट, डैशबोर्ड विजेट, प्रवेश-पत्र + ID कार्ड | प्रवेश-पत्र/ID कार्ड है; Previous Balance इस हिस्से में जोड़ा | आंशिक — Fee Heads स्क्रीन, वेतन पर्ची/शीट, कई विजेट बाकी |
| 15. अग्रिम फीस, सक्रिय/निष्क्रिय अलग स्क्रीन, Alumni, पूछताछ, छुट्टी अर्ज़ी, Payroll Heads, सूचना, आगंतुक, भंडार | पूछताछ, सूचना, भंडार है | आंशिक — अग्रिम फीस, Alumni, छुट्टी अर्ज़ी, आगंतुक पंजी, Payroll Heads नहीं |
| 16. Admin जोड़े, शिक्षक/स्टाफ अपना पासवर्ड बनाए, फ़ोटो | खाता बनाना है, फ़ोटो दिखती है | आंशिक — फ़ोटो अपलोड/काटना (crop) बाकी; Pending जोड़ना जाँच बाकी |
| 17. स्टाफ पूरी जानकारी, व्यावहारिक वेतन, लाइब्रेरी अधिकार, नियुक्ति पत्र | स्टाफ सूची/वेतन है | आंशिक — नियुक्ति पत्र, निजी जानकारी (केवल Admin), लाइब्रेरी उपस्थिति नहीं |
| 18. अकादमी लोगो एक बार, हर जगह वही | लोगो Settings में है | है (दस्तावेज़ों में हर जगह जाँच बाकी) |
| 19. विद्यार्थी अंतराल (बीच में बंद, फिर वापस), दिन-हिसाब फीस | नहीं | **नहीं** — अंतराल अभिलेख व फीस नियम बाकी |
| 20. बैच बदलना (तिथि + फीस महीना + इतिहास) | नहीं (बदलें फ़ॉर्म से बैच बदलता है) | **नहीं** |
| 21. टेस्ट/अंक, फीस रिपोर्ट, बैच समय-सारणी, आज की कक्षा | टेस्ट व समय-सारणी है | आंशिक — अंक भरना/परिणाम/परिणाम-पत्र व फीस रिपोर्ट बाकी |
| 22. विद्यार्थी/अभिभावक पोर्टल, भाई-बहन/परिवार, ऑनलाइन UPI फीस + Admin पुष्टि | पोर्टल व ऑनलाइन अनुरोध पुष्टि है | आंशिक — परिवार फीस एक साथ, QR/UPI भरना बाकी |
| 23. महीना-वार अपेक्षित फीस, प्रवेश-पत्र शर्तें | शर्तें तय (English) हैं | आंशिक — दिन-हिसाब अपेक्षित फीस व शर्तें बदलना बाकी |
| 24. SIM से स्वतः SMS, अभिभावक लिंक, Android ऐप | नहीं (`sms_queue` में डालना इस हिस्से से शुरू) | **नहीं** — SMS पृष्ठ, लिंक, ऐप बाकी |
| 25. वेतन SMS + वेतन पर्ची लिंक | नहीं | **नहीं** |
| 26. पूरी देवनागरी / Complete English, बैच-वार सहेज | भाषा ढाँचा है, बैच-वार सहेज इस हिस्से में जोड़ा | आंशिक — शेष स्क्रीनों का अनुवाद बाकी |
| 27/46. जन्मदिन शुभकामना SMS बटन से, संदेश बदलना | डैशबोर्ड पर जन्मदिन सूची है | आंशिक — SMS बटन/संदेश बदलना नहीं |
| 28. रिपोर्ट — बैच-वार, तिथि-वार (6 रिपोर्ट) | CSV कुछ जगह है | **नहीं** — रिपोर्ट स्क्रीनें बाकी |
| 29. लगातार 5 दिन अनुपस्थित SMS, निष्क्रिय का पूरा अभिलेख, निष्क्रिय बकायादार | निष्क्रिय छाँटना है; प्रोफ़ाइल इस हिस्से में जोड़ी | आंशिक — 5-दिन SMS व निष्क्रिय बकायादार नहीं |
| 30. निष्क्रिय की जमा फीस हिसाब में | जमा सूची में रहती है | आंशिक — हिसाब/रिपोर्ट में गिनती की जाँच बाकी |
| 31/56. रोज़ अनुपस्थित SMS | इस हिस्से में जोड़ा | है (डैशबोर्ड बटन व 5-दिन वाला बड़ा संदेश बाकी) |
| 32. बैच विषय (tick + पूर्णांक) | बैच में विषय क्षेत्र है | आंशिक — विषय tick/पूर्णांक फ़ॉर्म बाकी |
| 33. नया सत्र, समूह प्रवेश, परीक्षा तिथि-पत्रक, छुट्टी सूचना, फीस/पुस्तक स्मरण, अपना वेतन, UPI नंबर | नहीं | **नहीं** |
| 34. छोटा SMS (70 अक्षर = 1 SMS), छोटा लिंक | अनुपस्थित संदेश छोटा रखा गया है | आंशिक — बाकी संदेश/लिंक व्यवस्था नहीं |
| 35. प्रमाण-पत्र / प्रवेश-पत्र (admit card) | नहीं | **नहीं** |
| 36. फीस किस्त, लाइब्रेरी जुर्माना, दस्तावेज़ | किस्त सूची + जोड़ना इस हिस्से में जोड़ा | आंशिक — किस्त माफ़/स्मरण, जुर्माना, दस्तावेज़ नहीं |
| 37. व्यवहार टिप्पणी | नहीं | **नहीं** |
| 38. मेधा सूची | नहीं | **नहीं** |
| 39. पूरी प्रति (xlsx) + वापसी, प्रवेश इतिहास, मज़बूत पासवर्ड, कुल जमा केवल Admin | JSON प्रति/वापसी है | आंशिक — xlsx प्रति, प्रवेश इतिहास, कुल-जमा छिपाना जाँच बाकी |
| 40. Admin दोहरी पुष्टि (TOTP) | नहीं | **नहीं** |
| 41/48. विद्यार्थी/अभिभावक व शिक्षक डैशबोर्ड | पोर्टल है, डैशबोर्ड है | आंशिक — गोल घेरा/विषय-वार रूप व शिक्षक अपना डैशबोर्ड बाकी |
| 42. पूरी जाँच के सुधार (हिसाब/सुरक्षा) | — | आंशिक — नए में वही जाँच फिर करनी होगी |
| 43/59. पत्र/दस्तावेज़ हमेशा देवनागरी, letterhead | रसीद/ID/प्रवेश-पत्र English में हैं | **नहीं** — देवनागरी दस्तावेज़ + letterhead बाकी |
| 44. 18 सुधार (अभिभावक डैशबोर्ड, drop-down, फ़ोटो crop, नाम पर डैशबोर्ड आदि) | नाम-प्रोफ़ाइल इस हिस्से में जोड़ी | आंशिक — शेष सुधार बाकी |
| 45. ऐप से WhatsApp साझा | नहीं (वेब WhatsApp लिंक है) | **नहीं** |
| 47/57. झिलमिलाहट ठीक, निष्क्रिय/हटाने पर पूरा नाम लिखना, तेज़ छवि साझा | नहीं | **नहीं** |
| 48. पेशेवर SMS पृष्ठ, प्रवेश अधिकार टिक, मार्गदर्शिका | नहीं | **नहीं** |
| 49–54. थीम/भाषा सफ़ाई, navigation, डैशबोर्ड KPI, प्रोफ़ाइल tabs, i18n + dark mode, सूचना केंद्र/पूछताछ board/टेस्ट विश्लेषण | थीम, dark mode, navigation, KPI कुछ है | आंशिक — सूचना केंद्र, board, विश्लेषण, प्रोफ़ाइल tabs बाकी |
| 55. लाइब्रेरी सदस्य लिंक व डैशबोर्ड | नहीं | **नहीं** |
| 58. प्रोफ़ाइल chips, 4 गोल बटन, उपस्थिति ring | chips + कॉल/WhatsApp इस हिस्से में जोड़े | आंशिक — ring व शेष रूप बाकी |
| 60. तेज़ी — चुनिंदा refresh, service worker, perf panel | PWA है | आंशिक — चुनिंदा refresh जाँच बाकी |
| 61. बड़ी स्क्रीन layout | sidebar है | आंशिक — प्रोफ़ाइल दो-स्तंभ आदि बाकी |

## आगे का क्रम (सुझाव, अधिकार बदले बिना)

1. शेष स्क्रीनों की पूरी हिंदी (देवनागरी, शिष्ट) / पूरी English।
2. SMS पृष्ठ + अभिभावक लिंक + बाकी SMS प्रकार (फीस, जन्मदिन, 5-दिन अनुपस्थित)।
3. Fee Heads, अग्रिम फीस, परिवार फीस, फीस रिपोर्ट व रिपोर्ट स्क्रीनें।
4. अंतराल, बैच बदलना, नया सत्र, समूह प्रवेश।
5. अंक/परिणाम/मेधा सूची, प्रमाण-पत्र/प्रवेश-पत्र, दस्तावेज़, व्यवहार टिप्पणी।
6. देवनागरी letterhead दस्तावेज़, वेतन पर्ची/शीट, नियुक्ति पत्र।
7. दोहरी पुष्टि, पूरी प्रति (xlsx), प्रवेश इतिहास।

## Dusra hissa (19 Dec 2026 raat)
- Library sadasya Link bhejiye button + portal library dashboard joda.
- Dastavej letterhead: pravesh-patra, praman-patra, ID card Devanagari.
- Janmadin button (haath se) + Settings template joda.
Baki: hisab gahrai, SMS screen, backup/restore xlsx, adhikar barikiyan, reports, antaral/batch badalna, ank/parinaam.

## Teesra hissa (19 Dec 2026 raat)
- Hisab gehrai: session, mahine-vaar aay/kharch/bachat, varshik table, salary sheet; kul/vetan sirf Admin.
- SMS screen Settings me: pending/recent, akshar ginti, parent link band karna.
- Backup/restore sirf Admin, dohri pushti, sms_queue/parent_links bahar.
Baki: adhikar barikiyan, reports, antaral/batch badalna, ank/parinaam, Android SMS sender.

## Family/UPI/Advance/Fee-Heads/Defaulter hissa (19 Dec 2026 raat)
- Family tab Fees me: parivaar banana, bhai-behen jodna/hatana, mahine ka kul baki, ek saath fees (har hisse ki alag entry, family_group).
- Portal: student dashboard + parivaar kul baki + UPI QR/ID/mobile + hisse chun kar UTR bhejna (submit_online_payment RPC); Settings me alag Online UPI section (sirf Admin). Confirm/reject sirf Admin.
- Advance fees 1-12 mahine collect me: linked entries (advance_group), kul discount hisso me, pehle se jama mahine ghate hue.
- Fee Heads tab: CRUD (apna naam bhi, batch-scope, active/band, hatana sirf Admin) + collect me tick karke lagana (heads snapshot raseed par).
- Defaulter: mahina + batch chhantna, SMS smaran (ek/ sab, 70 akshar Devanagari, dedupe), WhatsApp; kul bakaya/online kul sirf Admin.
- Naya schema: schema_family_upi_advance.sql (schema.sql Section 49) — Supabase me chalana baki hai; UPI ID/naam/mobile Admin ko Settings me bharna hai.

## Chautha hissa + poora milan (19 Dec 2026 raat)
- Adhikar: Admin rights tab me batch ticks + library/admission ticks; teacher sirf tick batch; kul sangrah sirf Admin.
- Reports: vidyarthi, fees (manager, kul Admin), upasthiti; CSV/print.
- Antaral/batch badalna history ke saath; ank/parinam/medha suchi; timetable day fix.
- Enquiry board, leave, notice/event, visitor, stock; certificate/admit card; behaviour notes.
- Family/sibling, online UPI/QR/UTR/Admin confirm-reject, advance fees, fee heads, defaulter SMS.
- CSV 21 suchiyan, history/search/filter/undo (before_data wale naye log), global search receipt/actions, notification centre.
Baki saaf suchi:
1. Supabase me schema_family_upi_advance.sql chalana; Admin UPI ID/naam/mobile bharna.
2. Android SIM SMS sender naye management ke liye (pending SMS asal bhejna), phone live test.
3. Undo ke liye purane mutation callers me beforeData jodna; purane log undo nahi honge.
4. Gap dinon ki fees/attendance ginati Fees/Attendance me jodna; naam likhkar inactive/delete niyam.
5. Parent portal me behaviour notes dikhana; logged-in student portal UPI submit.
6. Data-star RLS: Principal/tick teacher fee rows padh sakta hai—band karna Tathagata nirnay.
7. Kuch purani kamiyan: redo/trash screen, photo crop/upload jaanch, salary slip/heads gehrai, alumni/advance kuch hisse, new session/bulk admission/date-sheet gehrai, Admin 2FA, xlsx backup, poori Hindi har screen jaanch.

## Undo/Redo + naam likhkar delete/inactive + parent link (19 Dec 2026 raat)
- Undo/redo: Settings itihas me wapas liye badlav par "फिर से लगाइए" (Redo); undo ke samay after_data me badle column ki purani sthiti rakhi jati hai. Create ka undo record ko kachre me bhejta hai. Kachra screen (Settings itihas) se student/teacher/staff/library member wapas.
- Student/teacher/staff/library save, gap, batch change, inactive/delete par beforeData log — undo chalega.
- Delete/Inactive se pehle poora naam likhna padega: student (antaral + delete), library member, teacher, staff. Naam jaise likha waisa milan, bade-chhote akshar ka fark nahi. Active aasan.
- Parent link: student suchi (desktop/mobile) aur profile se "Link भेजिए"; SMS ek count (70 akshar), ek din ek baar, abhibhavak mobile par. Link par poora student dashboard: fees, upasthiti kul/aaj-kal, test, medha, shikshak ki baat, samay-saarini, tithi-patrak, library, soochna, UPI. Link band karna Settings SMS screen se (pehle se tha).
- Naya schema: schema_parent_link_sms.sql (sms_queue kind parent_link) — chalana baki; na chala ho to site purane kind se bhejti hai.
Baki: Android SIM SMS sender + phone live test, gap dinon ki fees/attendance ginati, Admin UPI bharna, kuch purani gehrai (photo crop, salary heads, alumni, new session/bulk, 2FA, xlsx, poori Hindi jaanch).

## Gap fees + Hindi jaanch + Android SMS rasta (19 Dec 2026 raat)
- Gap dinon ki fees ginati (`src/lib/gapFees.ts`): poora mahina band = fees 0 (mode kuchh bhi ho), aadha mahina fee_mode se (din ke hisab / maaf / poori). Lagu: Fees collect (har advance mahina alag), purana bakaya (previous balance), bakayadar (defaulter) suchi, parivaar hisse, student profile bakaya. Vilamb shulk/fee heads gap se nahi katte. Collect aur bakayadar suchi me antaral ki tippani dikhti hai.
- Poori Hindi jaanch: Fees collect/rasid/history, Students suchi/form/batch, Library, Auth, Attendance, AppShell, Primitives, PWA sthapna, Documents ke button/form (dastavej hamesha Devanagari), Portal (abhibhavak, poori Devanagari shisht) — English-only aur mixed (Link/Settings/tap/tick aadi) linein theek. Raseed ab poori Devanagari.
- Android SIM SMS rasta (`src/lib/smsBridge.ts`): web bridge AndroidSms.sendSms/shareText/isApp, __smsResult jawab, pending SMS app khulne par (Admin/Principal, swatah SMS chalu ho to) daave (pending->sending) ke saath SIM se; 10 minute purani sending phir uthti hai. Settings SMS suchi me har pending/failed par ek-tap bhej button (app me SIM se, browser me sandesh app khulta hai, sent_via manual), app/browser sthiti aur suchi apne aap taaza. Android app ab management.tathagatapsc.in kholta hai.
- Baki: APK banana aur phone par asal SMS jaanch (build is hisse me nahi kiya gaya); Supabase me student_gaps/sms_queue schema chala hona chahiye (na chala ho to fees purane tareeke se, SMS suchi khali dikhegi).

## Bache features antim hissa (19 Dec 2026 raat)
- Photo crop/upload, alumni, naya session bulk move, bulk admission.
- Salary slip/heads gehrai, Admin 2FA, xlsx backup/restore.
- Gap dinon ki fees ginati, poori Hindi jaanch, Android SIM SMS bridge taiyar (APK/phone test baki).
Baki saaf: APK banana + phone par SMS/photo jaanch, Supabase me schema_photo_alumni_bulk_session.sql chalana, Dashboard me TOTP chalu karke Admin 2FA lagana, Admin UPI bharna.

## Samay dropdown + chhuti cheezen (19 Dec 2026 raat)
- Ghadi wala time picker hataya: batch shuru/khatm, timetable, pariksha pravesh-patra aur visitor samay ab saral dropdown — ghanta 1-12, minute 00/15/30/45, AM/PM. Purana minute (jaise 2:40) suchi me dikhta hai, samay chupchaap nahi badalta. Din tick vaise hi.
- Batch vishay tick + poornank batch form me (preset + apna vishay), test banate samay yahi vishay aate hain.
- Niyukti patra teacher/staff suchi se: letterhead, chuni bhasha me poora patra, naram sharten, vetan sirf Admin ko dikhana/chhupana, WhatsApp/share/print.
- Upyog margdarshika Settings me naya tab, download bhi.
Baki saaf: APK banana + phone par SMS/photo jaanch, Admin 2FA lagana.

## Naam sudhar (19-20 Dec 2026 raat)
- Academy ka Hindi naam har jagah "तथागत PSC Academy" (pehle "तथागत PSC अकादमी" / chhota "तथागत अकादमी"): letterhead dastavej, header, login, parent portal, raseed, WhatsApp/SMS hastakshar, janmadin default template. English me "Tathagata PSC Academy" vaise hi. Aam shabd "अकादमी" (jaise "अकादमी में बताएँ") vaise hi rakha.
- SMS ek hi rahe isliye fees smaran fallback chhota kiya; anupasthiti SMS me lamba naam ho to chhota hastakshar "-तथागत".
- Dhyaan: Settings me pehle se save janmadin template ho to wahan naam haath se badalna hoga.

## Gahari jaanch (20 Dec 2026 raat)
- Backup me chhuti 11 table jodi: test_marks, fee_heads, student_gaps, student_batch_changes, student_behaviour_notes, exam_sheets, visitors, leave_requests, inventory_moves, teacher_private, staff_private. FK kram theek (online payments fees se pehle, book_issues library payments se pehle, recurring expenses se pehle). Paginated export me order, restore me ek-ek record phir + dusra chakkar. XLSX me logo data-url chhoda (Excel cell seema). CSV formula injection rok.
- Fees: advance chhoot bakaya/defaulters/receipt/family me ghategi; pehle darj heads/late fee collect me judega; late fee 7 tarikh niyam (gap/pravesh/pehle darj par nahi); kist jama par ghategi. Fees/Hisab/Staff sirf Manager; Reports me Principal ko jama rakam nahi; Dashboard gatividhi sirf Admin.
- Attendance: load fail/future date par save band; badlav par "saheji" nishan hatega; absent SMS sirf aaj, number saaf; Hindi tab/heading.
- Library: adhikar gate, seat dohraav/seema rok, kitab dena/vapsi dohri tap se surakshit, fees rakam/dohraav janch, seat click par sahi rakam.
- Students: teacher ko sirf apne batch; parent link URL kabhi na kate; batch naam dohraav rok. Staff/Joining letter part-time + vetan band se shuru. Timetable teacher ko sirf apne batch. Portal galat link saaf sandesh. Logout par cache saaf. Undo/SMS claim janch. Bhasha: log out, link/profile/dashboard Hindi me, takneeki SQL line hatayi.
Baki saaf: APK + phone SMS/photo janch; Admin 2FA lagana; backup se naye Supabase par poora restore (auth user/photo file) alag runbook chahiye; 2FA data-star (RLS aal2) aur Principal data-star adhikar Tathagata nirnay; kuch gehrai (bulk admission dohraav, photo crop kinara, portal UPI advance).

## Teacher dashboard vetan + photo jaanch (20 Dec 2026)
- EmployeeDashboard (teacher/staff) me "Mera Vetan / मेरा वेतन" khand: is mahine ka tay vetan, mila, baki, advance katauti + advance baki, bonus/katauti line, pichhle 6 mahine ki table (mila/advance katauti/baki), haal ke 5 bhugtan. Sirf apni panktian (RLS own-select pehle se tha); baki ka niyam vetan parchi jaisa.
- Photo jaanch: EmployeeDashboard me photo_url seedha img me ja raha tha (private bucket ka rasta, photo nahi dikhti) — Avatar (signed URL) kiya. Avatar/PhotoField/Documents (ID/patra/admit) me tooti photo par naam ke akshar / "फ़ोटो" vikalp. Crop ka gola chhote phone ke hisab se chhota hota hai (264 se kam), kinara nahi katega.
- List/profile/ID me photo pehle se signed URL se aa rahi thi (Avatar/usePhotoUrl), crop 300x300 <30KB, save par refresh — jaanch me sahi paya.
Baki: phone par asal teacher login se vetan + photo live jaanch.

## Web -> Management milan (20 Dec 2026)
- Web (academy-web-repo) ki har cheez management se milayi. Chhuti cheezen jodi: Library defaulters/fines/payments tabs, fine system, payments receipt, member documents, portal-link QR, link academy student, collect month; Portal employee salary portal, language/print, tabs/sibling, expiry, poori jankari; student documents, family edit, library attendance, 5+ din absent streak, exam date sheet banana, merit/admit Queue SMS, global instalments (waive), collection report method-wise (Admin), sessions list/switch, absent SMS template, parent_link_days, family link, payroll heads CRUD, private record, salary link QR, logins tab, terms editing; computeSmsStats, print rules.
- Management pehle se aage: undo/redo, naam likhkar delete/inactive, parent link dashboard, photo crop, alumni, naya session/bulk, salary slip/heads, 2FA, xlsx backup, gap fees, samay dropdown, batch vishay, niyukti patra, margdarshika, naam तथागत PSC Academy, teacher vetan dashboard, UPI.
Baki: push parent karega; phone live janch; documents bucket/table aur kuch schema live hone ki pushti; APK SMS janch; Admin 2FA lagana.

## Saare template ek jagah (20 Dec 2026)
- Settings me ek hi "संदेश और पत्र / Templates" hissa (sirf Admin): khoj + shreni, jhalak, jagah-dharak chip ({name}, {amount}, {link} aadi), SMS akshar ginti, mool sandesh par laana, sab badlav ek saath sahejna. Purane pate #/settings/birthday aur #/settings/terms yahin khulte hain. Operations se absent template editor aur Settings se alag janmadin/sharten tab hataye — badalna ek hi jagah.
- Kul 55 template: SMS (pravesh, fees jama/aanshik/smaran, kist smaran, anupasthiti aaj + lagatar 5+ din, janmadin, abhibhavak link, medha, pariksha pravesh-patra; library pravesh/jama/aanshik/smaran/link/pustak vapsi; vetan poora/aanshik/advance), WhatsApp Hindi+English (fees/kist/library smaran, pustak vapsi, dashboard/library/vetan link, poochtaachh, vidyarthi abhivaadan), patra/rasid (dastavej neeche ki pankti Hindi/English, pravesh-patra shuruaat + ant, praman-patra path, pariksha pravesh-patra nirdesh, pehchan-patra pankti, niyukti patra shuruaat Hindi/English, fees/library rasid pankti, vetan parchi pankti Hindi/English), sharten (pravesh Hindi/English, niyukti Hindi/English).
- Naye bhejne wale jude: ek-ek naya pravesh (bulk par nahi), fees jama/aanshik (collect, parivaar, online pushti, kist jama), library pravesh/jama/aanshik, library bakaya SMS button, pustak vapsi SMS button, lagatar anupasthiti SMS button. Vetan SMS pehle jaisa haath ke button se; aanshik ho to baki rakam wala sandesh.
- Niyam vaise hi: janmadin sirf button par, poora naam jaisa likha; SMS 70 akshar me laane ke liye naam chhota, link kabhi kata nahi; pravesh-patra sharten hamesha Devanagari, niyukti patra chuni bhasha me. Purani kunji (birthday_sms_template, absent_sms_template, sms_tpl_absent, admission_terms, joining_terms) padhi aur save par likhi bhi jati hain.
- Naya schema: schema_templates.sql (schema.sql Section 50) — Supabase me chalana baki hai. Isse template sab sakriya login padhenge (badalna sirf Admin) aur sms_queue me absent_streak prakar judega. Na chala ho to Admin/Principal ke badle sandesh chalenge, teacher ke bheje SMS me mool sandesh ja sakta hai; lagatar anupasthiti SMS purane prakar se jayega.
Baki: schema_templates.sql chalana; phone par Templates screen + ek-ek SMS/patra live jaanch.

## SMS Template tab phone par dikhai (20 Dec 2026)
- TemplatesPanel sahi judaa tha, sirf Admin ko; par tab ka naam "संदेश और पत्र" tha aur phone par khisakne wali patti me paanchva tha — isliye nahi dikha.
- Tab ka naam saaf "SMS Template" kiya, SMS tab ke turant baad aage rakha; panel shirshak "SMS Template — संदेश और पत्र"; #/settings/sms-template pata bhi khulta hai.

## Profile photo par direct click (20 Dec 2026)
- Student suchi (desktop/mobile) + student profile, teacher/staff suchi me photo par seedha click: camera/gallery khulta hai, chunte hi gol crop, 300x300 <30KB hokar seedha save; form kholna nahi padta. Camera ka chhota nishan photo par dikhta hai. Sirf Manager (Admin/Principal) ko click chalega, baki ko photo vaise hi dikhegi.
- Form me bhi photo par click chalega (student/teacher/staff), button vaise hi hai.
Baki: phone par asal camera/gallery se live janch.

## Pichhli upasthiti sirf Admin (20 Dec 2026)
- Vidyarthi, shikshak, staff, library — chaaro upasthiti: pichhli tarikh ki entry sirf Admin laga/badal sakta hai; Principal/teacher/staff sirf aaj ki.
- Site par pichhli tarikh chunte hi gair-Admin ko suchna dikhti hai aur P/A/L, sab-upasthit, avkash karan, save button band ho jate hain (AttendanceView + LibraryAttendancePanel). Margdarshika me bhi line jodi.
- Database-star rok: schema_past_attendance_admin.sql (schema.sql Section 51) — insert/update policy me is_super_admin ya date = aaj (Asia/Kolkata); delete pehle se sirf Admin. Backup restore Admin karta hai, isliye purani upasthiti restore hogi.
Baki: Supabase me schema_past_attendance_admin.sql chalana; phone par Principal/teacher login se pichhli tarikh live janch.

## Pichhli attendance Admin-only suchna (20 Dec 2026)
- Pichhli tarikh chunte hi Attendance screen par saaf suchna: Admin ko "aap Admin hain, aap badal sakte hain", Principal/teacher ko tala (lock) suchna aur P/A/L/save band. Chaaro upasthiti (vidyarthi/shikshak/staff/library) par lagu.
- Database rok ke liye schema_past_attendance_admin.sql Supabase me chalana baki hai.

## Teacher login se pichhli attendance (20 Dec 2026, dobara jaanch)
- Role pehchan: profile.role normalize (trim/lowercase) karke sirf 'admin' = Admin; teacher/principal kabhi Admin nahi.
- Save ke samay database se taaza role jaanch (attendanceGuard) — vidyarthi/shikshak/staff/library chaaro save aur undo/redo par; jaanch fail = rok.
- Pichhli tarikh wali suchna-patti me login naam + role dikhta hai, taaki phone par saaf pata chale kis id se login hai.
- Service worker update har minute/app par wapas aane par jaanch, naya version chalu hote hi ek reload — purana cached version atka nahi rahega.
- schema_past_attendance_admin.sql majboot: chaaro tables ki SAARI purani policies pehle hat ti hain (permissive OR bypass band), phir select/insert/update/delete nayi; is_super_admin role normalize karta hai.
Baki: Supabase me schema_past_attendance_admin.sql chalana (pichhli browser koshish me ye file nahi chali thi); phone par teacher login se pichhli tarikh live janch. Agar banner me role 'admin' dikhe to teacher id ko asal me admin role mila hai — Settings se role teacher karna hoga.

## Manage -> Management poora milan (20 Dec 2026 shaam)
- Teen hisso me gahari jaanch: user sahi the, kai cheezen chhuti thi. Sab jodi:
- Students: poora form (portal email, class, mata-pita mobile/kaam, dharm/varg dropdown), admission no auto+duplicate rok, list chips (fees baki/poori/ladke/ladkiyan)+due badge, batch band/chalu+subjects card par, gap/batch-change sudhar, profile se fees/family button, session fee-mahina+karan.
- Attendance: purani tarikh par batch/gap/inactive ka hisaab, sab-batch save, teacher/staff alag save, mahine ke hazir din, absent SMS badge.
- Fees: inactive/alumni fees, mahina-dar-mahina purana bakaya (bina-entry mahine samet), batch-change/pro-rata fees, defaulter late fee, tay rakam badalna+credit, advance/family sanyukt raseed (image/SMS/share/agla vidyarthi), kist plan/edit/delete/un-waive/auto reminder, fees report saal+library+chart.
- Hisab: entry edit/delete, recurring CRUD, expense khoj/category, paid_on mahina ginti, calendar saal.
- Library: bulk kitabein, kitab edit/delete, kul bakaya+sabko SMS+inactive jama, jurmana baki rakhkar wapsi, khoj/filter/trash, tarikh khane, search-select, saptahik wapsi reminder, raseed image/SMS.
- Staff: vetan upasthiti-katauti sujhav, baki rakam prefill, bakaya list/Pay, vetan sheet poori+print, auto SMS, profile sheet, batch tick, khoj, joining letter auto+SMS.
- Academics: test edit, timetable edit/note/aaj ki class, date-sheet edit/prefill/bhejna, admit batch print-all, result card, poori merit document+SMS sabko, chhutti/atirikt kaksha SMS, behaviour SMS, enquiry board+dar.
- Dashboard/Portal/Docs/Settings: absent list/SMS, aaj class, batch ladke/ladkiyan, KPI/due/estimate/backup reminder; logged-in student/parent portal + signup role; document image share/download + bhasha toggle; backup share+tarikh, pending user, login history, own undo, trash vistaar, SMS cancel, guide vistaar, logo hatana.
Baki saaf: push parent karega; phone live janch; kuch schema/RPC live pushti (parent_view fields, sms kind holiday, login_history); teacher batch tick login judne par hi save; Add&Link form prefill; logged-in portal UPI/merit.

## Mobile UI 360px (20 Dec 2026 raat)
- Login: mobile par brand patti chhoti, marketing hissa chhupa, form turant dikhta hai.
- Header/bottom menu/drawer 360px ke hisaab se; main padding aur bottom jagah theek.
- Button/tab/section-header/sheet footer wrap hote hain, kata nahi; tab khiskane wali patti nahi, ek screen par saaf rows.
- Input 16px (zoom nahi), 44px touch; table sirf apne dabbe me khisakti hai, page sideways nahi.
- Dashboard quick action, attendance 7 din, enquiry board, portal header/sibling, staff payroll stats, document preview mobile par theek.
Baki: push parent karega; phone par 360px live janch.
