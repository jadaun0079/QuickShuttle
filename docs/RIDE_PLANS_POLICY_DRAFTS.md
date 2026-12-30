# Ride Plans policy drafts

These are engineering drafts, not published legal documents. The six draft records and sample-product links are created only by the reasoned admin seed action in `backend/ridePlans/seed.js`. All retain `status:DRAFT`, `legalConfigured:false` and unresolved contact placeholders. Publication rejects incomplete placeholders. Admin must review the exact product-specific coverage, tax, business facts, effective date and English/Hindi wording before publication.

## Documents and required facts

| Public type | Draft purpose | Verify before publication |
| --- | --- | --- |
| `ride-pack` | Personal credits, coverage, caps, activation/queue, validity, booking horizon, seat availability, early cancellation credit and separate fee, unused expiry and non-refundable fulfilled purchase | Actual included routes/cities, caps/price, legal support identity and exceptions |
| `flexi` | Exact operating calendar, weekdays, independent directions/seats, explicit alternatives, refundable versus Super Saver, changes and remaining-pass closure | Operating/holiday calendar, extension ceiling, prices and support contact |
| `cancellation` | Exact T−30 boundary, fee base ₹50/tax ₹9/capped gross, original-source monetary refund versus credit restoration, late/no-show, reschedule lock and operator remedy | Applicable fare/invoice treatment, provider refund support/timings, verified business contacts |
| `privacy` | Account, payment references, policy acceptance, credits, reservations, driver verification, optional passenger location and support processing | Actual providers, purposes, retention/deletion obligations, grievance contact and published business identity |
| `general-terms` | Exact purchased version, scope/tax/price, personal use, operational availability, legacy preservation and disputes | Verified legal entity, address, contact and applicable contractual obligations |
| `faq` | Pack versus Flexi examples, two units for return, capped unlimited, waiting packs, five-day horizon, fee settlement, refunds and legacy monthly compatibility | Match the published versioned rules and user-facing examples exactly |

The supplied specification's English draft bodies remain available in `QuickShuttle_Codex_Implementation_Prompt.md` sections 17–18; the backend seed provides shorter editable starting versions. The authoritative engine uses server quotes, not prose parsing. Purchased policy IDs and content hashes remain retrievable after later publication.

## Hindi drafting baseline

ये केवल समीक्षा के लिए प्रस्तावित नियम हैं। वास्तविक प्रकाशित योजना, कीमत, सेवा-क्षेत्र और खरीद के समय दिखाई गई शर्तें लागू होंगी।

- Ride Pack व्यक्तिगत है। एक तरफ की एक आरक्षित यात्रा में एक राइड लगती है; आने-जाने के लिए दो राइड लगती हैं। केवल पैक खरीदने से सीट या यात्रा का QR आरक्षित नहीं होता।
- Flexi Pass खरीदने से पहले उसकी सभी वास्तविक तारीखें, दोनों दिशाओं की बसें और सीटें देखनी होंगी। अलग सीट की जरूरत हो तो यात्री की स्पष्ट स्वीकृति ली जाएगी।
- प्रस्तावित पात्र शुरुआती रद्दीकरण की सीमा पिकअप से कम-से-कम 30 मिनट पहले है। ठीक 30 मिनट पहले प्राप्त अनुरोध पात्र है। शुल्क ₹50 और ₹9 GST, कुल ₹59 प्रति पात्र एकतरफा यात्रा है; नकद वापसी से रखा जाने वाला शुल्क उपलब्ध पात्र भुगतान से अधिक नहीं होगा।
- पात्र पैक रद्दीकरण पर मूल वैध पैक में एक राइड वापस आती है; पैक की कीमत का नकद रिफंड नहीं मिलता। शुल्क अलग देय हो सकता है। शुल्क बकाया होने से नए V2 आरक्षण रुक सकते हैं, लेकिन पहले से पुष्टि किए गए टिकट मान्य रहते हैं।
- देर से रद्दीकरण और अनुपस्थिति में सामान्यतः राइड वापस नहीं आती। ऑपरेटर की गलती से रद्द हुई यात्रा पर यात्री रद्दीकरण शुल्क नहीं लगेगा। पुराने मासिक टिकटों की खरीदी गई वैधता और QR नहीं बदले जाएंगे।
- रिफंड का अनुरोध होना बैंक में पैसा मिलने की पुष्टि नहीं है। भुगतान और रिफंड की स्थिति, स्रोत और संदर्भ खरीद के विवरण में देखे जा सकते हैं।

Hindi policy versions must be published as their own reviewed `locale:hi` records. An untranslated or unpublished exact version shows unavailable instead of silently displaying different purchased terms. Do not publish this baseline as a complete privacy notice or legal contract.
