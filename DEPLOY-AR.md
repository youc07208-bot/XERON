# نشر Xeron على الإنترنت ليراه الجميع (مجاناً — بدون خبرة برمجية)

الهدف: الحصول على رابط دائم مثل `https://xeron-xxxx.onrender.com` يفتحه أي شخص من أي جهاز، ويعمل عليه الميكروفون (HTTPS).

سنستخدم: **GitHub** (لتخزين الملفات) + **Render** (تشغيل الخادم مجاناً). المدة: نحو 5 دقائق، ولا تحتاج بطاقة بنكية.

ملفات المشروع الجاهزة: `server.js`، `index.html`، `package.json`، `render.yaml`، `Dockerfile`. (كلها موجودة في `xeron.zip`).

---

## الخطوة 1: حساب GitHub
1. ادخل https://github.com/signup
2. أدخل بريدك الإلكتروني، ثم كلمة مرور، ثم اسم مستخدم (بالإنجليزية، مثل `ahmad-xeron`).
3. أكّد البريد إن طُلب منك (تصلك رسالة من GitHub).

## الخطوة 2: إنشاء مستودع (Repository) ورفع الملفات
1. افتح https://github.com/new
2. Repository name: `xeron`
3. اختر **Public** (مهم: Render يحتاج مستودعاً عاماً في الخطة المجانية).
4. اضغط **Create repository**.
5. في صفحة المستودع اضغط على رابط **uploading an existing file** (أو Add file → Upload files).
6. اسحب الملفات التالية من مجلد `xeron.zip` المفكوك وأفلتها:
   - `server.js`
   - `index.html`
   - `package.json`
   - `render.yaml`
   - `Dockerfile`
   - `.gitignore` (اختياري: إذا لم يظهر بسبب إخفاء ملفات النقطة، يمكنك تجاهله)
7. انتظر حتى تكتمل الرفع، اكتب في خانة الوصف: `Xeron` ثم اضغط الزر الأخضر **Commit changes**.

## الخطوة 3: حساب Render
1. ادخل https://render.com → **Get Started**.
2. اختر **Sign in with GitHub** (الأسهل) ووافق على الصلاحيات.
3. إن طلب منك اختيار المستودعات: اختر **Only select repositories** ثم حدد `xeron` → Install/Authorize.

## الخطوة 4: النشر (Deploy)
1. من لوحة Render اضغط **New +** → **Web Service**.
2. اختر المستودع `xeron` → اضغط **Connect**.
3. املأ الحقول:
   - **Name:** `xeron` (أو أي اسم، سيصبح جزءاً من الرابط)
   - **Region:** أي منطقة قريبة
   - **Branch:** `main`
   - **Runtime:** Node
   - **Build Command:** `npm install --omit=dev`
   - **Start Command:** `node server.js`
   - **Instance Type:** `Free`
4. اضغط **Create Web Service** وانتظر حتى تنتهي التهيئة (تظهر سجلات في الأسفل، وعلامة Live خضراء).

## الخطوة 5: الرابط
- سيظهر لك رابط الخدمة في أعلى الصفحة مثل:
  `https://xeron-abc1.onrender.com`
- افتحه وشاركه مع الجميع — يعمل مع HTTPS، والميكروفون يعمل مباشرة.

---

## ملاحظات مهمة عن الخطة المجانية
- الخدمة المجانية **تنام** بعد نحو 15 دقيقة بلا زيارات، وتستيقظ عند أول زيارة (قد تتأخر 20–60 ثانية أول مرة فقط).
- الملفات التي يرفعها المستخدمون و`data/db.json` تُخزَّن على قرص مؤقت؛ عند إعادة نشر الكود أو إعادة تشغيل الاستضافة من طرف Render قد تُفقد البيانات. إن أردت بيانات دائمة دائماً استخدم VPS (انظر دليل الاستخدام — القسم 4، الخيار ب) أو أضف قرصاً دائماً على استضافة مدعومة (Fly.io / Railway / Koyeb).
- لتحديث الموقع لاحقاً: عدّل الملفات في GitHub (Edit file) وسيقوم Render بإعادة النشر تلقائياً.

## بدائل
- **Koyeb / Fly.io / Railway:** نفس الفكرة — اختر المستودع، أمر التشغيل `node server.js`، وأضف قرصاً دائماً (Volume) على `/app/data`.
- **VPS خاص بك:** دائم بالكامل، والخطوات في `xeron-guide-ar.md` القسم 4 + `README.md`.

## حل المشاكل
| المشكلة | الحل |
|---|---|
| Render يقول «No repository» | لم تمنح صلاحية الوصول للمستودع: Render → Account Settings → Git → Configure واختر `xeron`. |
| Deploy فشل | تأكد أن `package.json` و`server.js` داخل جذر المستودع (ليس داخل مجلد فرعي). |
| البناء يطلب build command | اتركه `npm install --omit=dev` أو `echo ok`. |
| الصفحة بطيئة أول فتح | الخدمة المجانية كانت نائمة، انتظر 30–60 ثانية ثم أعد التحميل. |
| الميكروفون لا يعمل | افتح الرابط `https://...onrender.com` (وليس http) وأذن للميكروفون من المتصفح. |
