# إعداد الرسائل النصية (Unifonic) — SMS setup (Unifonic)

دليل المالك لتشغيل رسائل رمز الدخول ورسائل الحجز الحقيقية عبر Unifonic باسم المرسل **Bookly**.
The owner's guide to turning on real sign-in codes and booking SMS through Unifonic, with the sender name **Bookly**.

> **لا تكتب أي مفتاح في المحادثة أو في ملف داخل المشروع.** المفاتيح تُدخل فقط في لوحة Supabase أو في سطر الأوامر على جهازك.
> **Never put a key in the chat or in a file in the project.** Keys go only into the Supabase dashboard or your own terminal.

حتى تكتمل هذه الخطوات يبقى كل شيء كما هو اليوم: رمز الدخول يعمل لأرقام الاختبار فقط، ورسائل الحجز تُحفظ دون إرسال (`recorded`).
Until these steps are done everything stays as it is today: sign-in codes work only for the test numbers, and booking SMS are kept without being sent (`recorded`).

**بعد التشغيل أيضًا:** الرسائل التي وُضعت في الطابور قبل حفظ مفتاح Vault (حجوزات التجربة وتذكيراتها) **لا تُرسل أبدًا**، وأرقام الاختبار (`+96650000XXXX`، ومنها `+966500000101` و`+966500000102`) **لا تصلها أي رسالة**.
**Also after the switch-on:** messages queued before the Vault key was saved (test bookings and their reminders) are **never sent**, and the test numbers (`+96650000XXXX`, including `+966500000101` and `+966500000102`) **never receive an SMS**.

---

## العربية

### ١. حساب Unifonic
افتح حسابًا في Unifonic (unifonic.com) وأكمل التحقق، ثم اشحن الرصيد.

### ٢. تسجيل اسم المرسل "Bookly"
من لوحة Unifonic اطلب تسجيل اسم المرسل **Bookly** للسعودية. يُطلب السجل التجاري (وقد يُطلب خطاب تفويض موقّع). الموافقة قد تأخذ عدة أيام، ولا تصل الرسائل باسم Bookly قبلها.

### ٣. إنشاء تطبيق والحصول على AppSid
من لوحة Unifonic: **Developers ← Applications** (قد تختلف التسمية قليلًا) أنشئ تطبيقًا لواجهة REST وانسخ الـ **AppSid**. هذا هو المفتاح؛ احتفظ به لنفسك.

### ٤. أخبر Claude
قل لـ Claude إن الحساب واسم المرسل والـ AppSid جاهزة — **دون** إرسال الـ AppSid نفسه.

### ٥. ضع المفاتيح في Supabase
**أ. مفاتيح الدالة (لرمز الدخول):** في لوحة Supabase: **Edge Functions ← Secrets** أضف:
- `UNIFONIC_APP_SID` = `<your AppSid>`
- `SMS_SENDER` = `Bookly` (اختياري؛ هذه هي القيمة الافتراضية)

أو من سطر الأوامر (يُحفظ الأمر في سجل الطرفية، لذا اللوحة أفضل):
```bash
npx supabase secrets set UNIFONIC_APP_SID=<your AppSid>
```

**ب. مفتاح Vault (لرسائل الحجز):** الأفضل من شاشة **Vault** في لوحة Supabase (**Integrations ← Vault ← Secrets**، وقد تختلف التسمية قليلًا): أضف سرًّا باسم `unifonic_app_sid` وقيمته `<your AppSid>`. وإن أردت اسم مرسل غير Bookly أضف سرًّا باسم `sms_sender`.

بديل عند الحاجة فقط — **SQL Editor** (يحتفظ المحرر بنص الاستعلام في سجله، لذا الشاشة أفضل):
```sql
select vault.create_secret('<your AppSid>', 'unifonic_app_sid');
-- اختياري: select vault.create_secret('<your sender name>', 'sms_sender');
```
بعد الخطوة ٦ تُرسل فعلًا رسائل الحجز التي تُنشأ **بعد** حفظ هذا المفتاح فقط. ما وُضع في الطابور قبله يُتخطّى (`before_sms_launch`) ولا يُرسل، وما حُفظ سابقًا (`recorded`) لا يُعاد.

### ٦. النشر (بموافقتك)
بعد موافقتك الصريحة ينشر Claude الدالة `send-sms` ويطبّق التعديل `0035_sms_unifonic.sql` على قاعدة البيانات:
```bash
npx supabase functions deploy send-sms   # بلا تحقق JWT (مضبوط في config.toml)
npx supabase db push
```

### ٧. تشغيل خطّاف إرسال الرسائل
في لوحة Supabase: **Authentication ← Hooks ← Send SMS**:
1. النوع: **HTTPS**.
2. الرابط: `https://<your project ref>.supabase.co/functions/v1/send-sms`
3. اضغط **Generate secret** وانسخ السر (يبدأ بـ `v1,whsec_`).
4. ضعه في **Edge Functions ← Secrets** باسم `SEND_SMS_HOOK_SECRET` — **قبل** تفعيل الخطّاف.
5. فعّل الخطّاف واحفظ.

أرقام الاختبار تبقى تعمل برمزها الثابت: Supabase لا يرسل لها أي رسالة.

### ٨. التجربة
- سجّل الدخول في التطبيق برقم حقيقي وتأكد أن الرمز وصل باسم Bookly.
- احجز موعدًا لرقم حقيقي (ليس من أرقام الاختبار)، ثم في **SQL Editor**:
  ```sql
  select kind, status, last_error from notifications where channel = 'sms' order by created_at desc limit 5;
  ```
  الحالة المتوقعة `sent` خلال دقيقة أو دقيقتين. **هذه أول تجربة حقيقية لقبول Unifonic لطريقة إرسال رسائل الحجز** (من قاعدة البيانات تُرسل الحقول في الرابط نفسه). إن ظهر `unifonic:...` أو `http_...` أو `no_response` فأخبر Claude بالحالة والرمز.

### ٩. قبل الإطلاق التجريبي
- راجع **Authentication ← Rate Limits** (عدد رسائل الدخول المسموح بها في الساعة) وعدّله بما يناسب التجربة.
- احذف أرقام الاختبار من **Authentication ← Sign In / Providers ← Phone** (قسم أرقام الاختبار)، وسيحذفها Claude من `supabase/config.toml`.

### تغيير المفتاح أو الإيقاف
- مفتاح جديد: حدّث `UNIFONIC_APP_SID` في Edge Functions ← Secrets، وعدّل قيمة `unifonic_app_sid` من شاشة Vault (تعديل القيمة لا يوقف شيئًا). بديل SQL:
  ```sql
  select vault.update_secret((select id from vault.secrets where name = 'unifonic_app_sid'), '<your new AppSid>');
  ```
- إيقاف رسائل الحجز: احذف السر `unifonic_app_sid` من شاشة Vault (أو `delete from vault.secrets where name = 'unifonic_app_sid';`) فتعود الرسائل إلى `recorded`. عند إضافته من جديد لا تُرسل الرسائل التي وُضعت في الطابور قبل الإضافة.
- إيقاف رمز الدخول عبر Unifonic: عطّل الخطّاف في **Authentication ← Hooks** (عندها لا يعمل إلا رقم الاختبار).

### عند وجود مشكلة
- في جدول `notifications` (عمود `last_error`):
  - `unifonic:ER-..` رمز رفض من Unifonic، `http_...` رد غير متوقع، `no_response` لا رد خلال ١٠ دقائق، `sms_post_failed` تعذّر إنشاء الطلب — كلها تُعاد مرتين بعد ٥ دقائق ثم تصبح `failed`.
  - `invalid_phone` رقم غير سعودي (`failed`).
  - `before_sms_launch` وُضعت قبل حفظ المفتاح، و`test_number` رقم اختبار (`skipped`، لا تُرسل).
- في سجل الدالة (**Edge Functions ← send-sms ← Logs**): `invalid_signature` (السر غير مطابق)، `hook_secret_missing`، `unifonic_key_missing`، `invalid_phone`، `bad_payload`، `unifonic:ER-..` أو `unifonic:http_...`، `unifonic_unreachable` (لا رد خلال ٣ ثوانٍ). لا يُسجَّل رقم أو رمز.

---

## English

### 1. Unifonic account
Open an account at Unifonic (unifonic.com), complete verification, and top up the balance.

### 2. Register the sender name "Bookly"
In the Unifonic console, request the sender name **Bookly** for Saudi Arabia. It needs the commercial registration (and possibly a signed authorisation letter). Approval can take several days; messages do not arrive as Bookly before it.

### 3. Create an app and get the AppSid
In the Unifonic console, **Developers → Applications** (names may differ slightly), create a REST application and copy its **AppSid**. That is the key; keep it to yourself.

### 4. Tell Claude
Tell Claude the account, the sender name and the AppSid are ready — **without** sending the AppSid itself.

### 5. Put the keys into Supabase
**a. Function secrets (sign-in codes):** in the Supabase dashboard, **Edge Functions → Secrets**, add:
- `UNIFONIC_APP_SID` = `<your AppSid>`
- `SMS_SENDER` = `Bookly` (optional; this is the default)

Or from a terminal (the command stays in your shell history, so the dashboard is better):
```bash
npx supabase secrets set UNIFONIC_APP_SID=<your AppSid>
```

**b. Vault secret (booking SMS):** preferably from the dashboard's **Vault** screen (**Integrations → Vault → Secrets**; names may differ slightly): add a secret named `unifonic_app_sid` with the value `<your AppSid>`. For a sender name other than Bookly, add a secret named `sms_sender`.

Fallback only — the **SQL Editor** (it keeps the query text in its history, so the Vault screen is better):
```sql
select vault.create_secret('<your AppSid>', 'unifonic_app_sid');
-- optional: select vault.create_secret('<your sender name>', 'sms_sender');
```
Once step 6 is done, only booking SMS created **after** this key was saved are really sent. Anything queued before it is skipped (`before_sms_launch`) and never sent; messages already `recorded` are not resent.

### 6. Deploy (with your yes)
With your explicit yes, Claude deploys the `send-sms` function and pushes migration `0035_sms_unifonic.sql`:
```bash
npx supabase functions deploy send-sms   # without JWT verification (set in config.toml)
npx supabase db push
```

### 7. Turn on the Send SMS hook
In the Supabase dashboard, **Authentication → Hooks → Send SMS**:
1. Type: **HTTPS**.
2. URL: `https://<your project ref>.supabase.co/functions/v1/send-sms`
3. Click **Generate secret** and copy it (it starts with `v1,whsec_`).
4. Add it under **Edge Functions → Secrets** as `SEND_SMS_HOOK_SECRET` — **before** enabling the hook.
5. Enable the hook and save.

The test numbers keep working with their fixed code: Supabase sends them nothing.

### 8. Check
- Sign in to the app with a real number and check the code arrives from Bookly.
- Book an appointment for a real number (not a test number), then in the **SQL Editor**:
  ```sql
  select kind, status, last_error from notifications where channel = 'sms' order by created_at desc limit 5;
  ```
  Expect `sent` within a minute or two. **This is the first real check that Unifonic accepts the way booking SMS are sent** (from the database the fields go in the URL itself). If you see `unifonic:...`, `http_...` or `no_response`, tell Claude the status and the code.

### 9. Before the pilot
- Check **Authentication → Rate Limits** (how many sign-in SMS are allowed per hour) and set it for the pilot.
- Remove the test numbers in **Authentication → Sign In / Providers → Phone** (test numbers section); Claude removes them from `supabase/config.toml`.

### Changing the key, or stopping
- New key: update `UNIFONIC_APP_SID` in Edge Functions → Secrets, and edit the value of `unifonic_app_sid` on the Vault screen (editing the value stops nothing). SQL fallback:
  ```sql
  select vault.update_secret((select id from vault.secrets where name = 'unifonic_app_sid'), '<your new AppSid>');
  ```
- Stop booking SMS: delete the `unifonic_app_sid` secret on the Vault screen (or `delete from vault.secrets where name = 'unifonic_app_sid';`) — messages go back to `recorded`. When it is added again, messages queued before that are not sent.
- Stop sign-in codes through Unifonic: disable the hook in **Authentication → Hooks** (then only the test numbers work).

### When something goes wrong
- In `notifications.last_error`:
  - `unifonic:ER-..` is Unifonic's refusal code, `http_...` an unexpected reply, `no_response` no reply within 10 minutes, `sms_post_failed` the request could not be made — each is tried twice more, 5 minutes apart, then becomes `failed`.
  - `invalid_phone`: not a Saudi mobile (`failed`).
  - `before_sms_launch`: queued before the key was saved; `test_number`: a test number (`skipped`, never sent).
- In the function's log (**Edge Functions → send-sms → Logs**): `invalid_signature` (secret does not match), `hook_secret_missing`, `unifonic_key_missing`, `invalid_phone`, `bad_payload`, `unifonic:ER-..` or `unifonic:http_...`, `unifonic_unreachable` (no answer within 3 seconds). No number or code is ever logged.
