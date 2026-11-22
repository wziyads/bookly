# تنظيف ملفات التخزين — Storage clean-up

دليل المالك لتشغيل حذف الصور التي لم يعد لها صاحب: صور الأنشطة والموظفين في الحسابات المحذوفة، وصور الحيوانات المحذوفة.
The owner's guide to turning on the removal of photos nobody owns any more: business and staff photos of deleted accounts, and photos of deleted pets.

> **لا تكتب السر في المحادثة أو في ملف داخل المشروع.** يُدخل فقط في لوحة Supabase أو في سطر الأوامر على جهازك.
> **Never put the secret in the chat or in a file in the project.** It goes only into the Supabase dashboard or your own terminal.

حتى تكتمل هذه الخطوات لا يُحذف أي ملف: تبقى الملفات في طابور الحذف (`storage_cleanup`) كما هي اليوم، ولا يضيع شيء.
Until these steps are done no file is removed: the files stay in the removal queue (`storage_cleanup`) as they are today, and nothing is lost.

---

## العربية

### ١. أنشئ سرًّا طويلًا
على جهازك، في الطرفية:
```bash
openssl rand -hex 32
```
انسخ الناتج (٦٤ حرفًا). هذا هو `<your secret>`؛ احتفظ به لنفسك. السر الأقصر من ٣٢ حرفًا لا يُقبل.

### ٢. أخبر Claude
قل لـ Claude إنك جاهز — **دون** إرسال السر نفسه.

### ٣. النشر (بموافقتك)
بعد موافقتك الصريحة ينشر Claude الدالة `storage-cleanup` ويطبّق التعديل `0040_storage_cleanup.sql` على قاعدة البيانات:
```bash
npx supabase functions deploy storage-cleanup   # بلا تحقق JWT (مضبوط في config.toml)
npx supabase db push
```

### ٤. سر الدالة
في لوحة Supabase: **Edge Functions ← Secrets** أضف:
- `STORAGE_CLEANUP_SECRET` = `<your secret>`

لا حاجة لإضافة شيء آخر للدالة: Supabase يعطيها عنوان المشروع ومفتاح الخدمة بنفسه.

### ٥. أسرار Vault
من شاشة **Vault** في لوحة Supabase (**Integrations ← Vault ← Secrets**، وقد تختلف التسمية قليلًا) أضف سرّين:
- `storage_cleanup_secret` = `<your secret>` (القيمة نفسها التي في الخطوة ٤ بالضبط)
- `project_url` = `https://<your project ref>.supabase.co` (عنوان المشروع كما هو: يبدأ بـ `https://`، دون مسار بعده ودون `/` في آخره؛ غير ذلك لا يُقبل ولا يُستدعى شيء)

بديل عند الحاجة فقط — **SQL Editor** (يحتفظ المحرر بنص الاستعلام في سجله، لذا الشاشة أفضل):
```sql
select vault.create_secret('<your secret>', 'storage_cleanup_secret');
select vault.create_secret('https://<your project ref>.supabase.co', 'project_url');
```
بعدها تعمل المهمة كل ١٥ دقيقة، وتحذف في كل مرة حتى ١٠٠ ملف من الأقدم إلى الأحدث، ولا تعمل إن كان الطابور فارغًا.

### ٦. التجربة
بعد ١٥ دقيقة تقريبًا، في **SQL Editor**:
```sql
select count(*) filter (where attempts = 0) as waiting,
       count(*) filter (where attempts between 1 and 4) as retrying,
       count(*) filter (where attempts >= 5) as stopped
  from storage_cleanup;
```
المتوقع أن يقلّ `waiting` حتى يصل إلى صفر. وفي سجل الدالة (**Edge Functions ← storage-cleanup ← Logs**) سطر مثل `storage-cleanup: removed=12 gone=0 failed=0`:
- `removed` ملفات حذفها Storage فعلًا في هذه المرة.
- `gone` ملفات لم يجدها Storage (حُذفت من قبل)؛ تُحذف صفوفها أيضًا.
- `failed` ملفات لم تُحذف؛ تبقى في الطابور (انظر «عند وجود مشكلة»).

**هذه أول تجربة حقيقية لحذف الملفات من Storage.** **إن كان `gone` كبيرًا في أول تشغيل** (أغلب الملفات أو كلها) **فأوقف المهمة فورًا** بحذف السر `storage_cleanup_secret` من شاشة Vault، **وأخبر Claude**: هذا يعني غالبًا أن اسم الحاوية أو شكل المسار في الطابور لا يطابق مكان الملفات في Storage، فتُمسح الصفوف دون أن تُحذف الملفات. وإن ظهر أي شيء آخر غير المتوقع فأخبر Claude بالسطر.

### تغيير السر أو الإيقاف
- سر جديد: حدّث `STORAGE_CLEANUP_SECRET` أولًا ثم قيمة `storage_cleanup_secret` في Vault. بين الخطوتين تُرفض المحاولات (`unauthorized`) ولا يُحذف شيء.
- الإيقاف: احذف السر `storage_cleanup_secret` من شاشة Vault، فلا تُستدعى الدالة ويبقى الطابور كما هو.

### عند وجود مشكلة
- في جدول `storage_cleanup` (العمود `last_error`، ولا يحمل أي مسار ملف):
  - `storage:<code>` رمز رفض من Storage (مثل `storage:NoSuchBucket`)، `storage:http_4..` رفض آخر، `storage:bad_reply` رد غير مفهوم، `bad_row` صف ناقص، `settle_failed` حُذف الملف أو فشل ولم يُحفظ ذلك في الطابور — كل واحد منها يزيد `attempts` بواحد.
  - `storage:unreachable` (لم يرد Storage) و`storage:http_5..` (عطل في Storage): انقطاع مؤقت، يُحفظ الرمز **دون** زيادة `attempts`، ويُعاد في المرة التالية.
  - بعد ٥ محاولات يتوقف الصف عن المحاولة ويبقى ليراه المشرف. بعد إصلاح السبب يمكن إعادة المحاولة:
    ```sql
    update storage_cleanup set attempts = 0, last_error = null where attempts >= 5;
    ```
  - الملف المحذوف من قبل يُعدّ `gone` ويُحذف صفه.
- في سجل الدالة: `unauthorized` (السرّان غير متطابقين)، `not_configured` (لا يوجد `STORAGE_CLEANUP_SECRET`)، `secret_too_short` (أقل من ٣٢ حرفًا)، `queue_unreadable` (تعذّر قراءة الطابور)، `unsaved=...` (صفوف تعذّر تحديثها؛ تُستكمل في المرة التالية، والصف الذي يتكرر فيه ذلك يُحسب محاولة). لا يُسجَّل أي مسار ملف.
- في سجل المهمة (`cron.job_run_details`): `APP:cleanup_post_failed` يعني أن قاعدة البيانات لم تستطع إرسال الطلب.

---

## English

### 1. Make a long secret
On your computer, in a terminal:
```bash
openssl rand -hex 32
```
Copy the output (64 characters). That is `<your secret>`; keep it to yourself. A secret shorter than 32 characters is refused.

### 2. Tell Claude
Tell Claude you are ready — **without** sending the secret itself.

### 3. Deploy (with your yes)
With your explicit yes, Claude deploys the `storage-cleanup` function and pushes migration `0040_storage_cleanup.sql`:
```bash
npx supabase functions deploy storage-cleanup   # without JWT verification (set in config.toml)
npx supabase db push
```

### 4. The function's secret
In the Supabase dashboard, **Edge Functions → Secrets**, add:
- `STORAGE_CLEANUP_SECRET` = `<your secret>`

Nothing else is needed for the function: Supabase gives it the project address and the service key by itself.

### 5. Vault secrets
On the dashboard's **Vault** screen (**Integrations → Vault → Secrets**; names may differ slightly), add two secrets:
- `storage_cleanup_secret` = `<your secret>` (exactly the same value as in step 4)
- `project_url` = `https://<your project ref>.supabase.co` (the project address as it is: starting with `https://`, no path after it and no trailing `/`; anything else is refused and nothing is called)

Fallback only — the **SQL Editor** (it keeps the query text in its history, so the Vault screen is better):
```sql
select vault.create_secret('<your secret>', 'storage_cleanup_secret');
select vault.create_secret('https://<your project ref>.supabase.co', 'project_url');
```
From then on the job runs every 15 minutes and removes up to 100 files each time, oldest first; it does not run while the queue is empty.

### 6. Check
After about 15 minutes, in the **SQL Editor**:
```sql
select count(*) filter (where attempts = 0) as waiting,
       count(*) filter (where attempts between 1 and 4) as retrying,
       count(*) filter (where attempts >= 5) as stopped
  from storage_cleanup;
```
Expect `waiting` to go down to zero. The function's log (**Edge Functions → storage-cleanup → Logs**) shows a line like `storage-cleanup: removed=12 gone=0 failed=0`:
- `removed`: files Storage really removed this time.
- `gone`: files Storage did not find (already removed); their rows are deleted too.
- `failed`: files not removed; they stay in the queue (see "When something goes wrong").

**This is the first real check of removing files from Storage.** **If `gone` is large on the first run** (most or all of the files), **stop the job at once** by deleting the `storage_cleanup_secret` secret on the Vault screen, **and tell Claude**: it most likely means the bucket name or path shape in the queue does not match where the files are in Storage, so rows would be cleared without the files being removed. If you see anything else unexpected, tell Claude the line.

### Changing the secret, or stopping
- New secret: update `STORAGE_CLEANUP_SECRET` first, then the value of `storage_cleanup_secret` in Vault. In between, calls are refused (`unauthorized`) and nothing is removed.
- Stop: delete the `storage_cleanup_secret` secret on the Vault screen; the function is no longer called and the queue is kept.

### When something goes wrong
- In `storage_cleanup.last_error` (it never holds a file path):
  - `storage:<code>` is Storage's refusal code (e.g. `storage:NoSuchBucket`), `storage:http_4..` another refusal, `storage:bad_reply` a reply that could not be read, `bad_row` an incomplete row, `settle_failed` the file was handled but the queue could not be updated — each of these adds one to `attempts`.
  - `storage:unreachable` (Storage did not answer) and `storage:http_5..` (a Storage fault) are outages: the code is kept **without** adding to `attempts`, and the row is tried again next time.
  - After 5 attempts a row is no longer tried and stays for an admin to see. Once the cause is fixed, it can be tried again:
    ```sql
    update storage_cleanup set attempts = 0, last_error = null where attempts >= 5;
    ```
  - A file that is already gone counts as `gone`, and its row is deleted.
- In the function's log: `unauthorized` (the two secrets differ), `not_configured` (no `STORAGE_CLEANUP_SECRET`), `secret_too_short` (under 32 characters), `queue_unreadable` (the queue could not be read), `unsaved=...` (rows that could not be updated; finished on the next run, and a row where this keeps happening uses up attempts). No file path is ever logged.
- In the job's log (`cron.job_run_details`): `APP:cleanup_post_failed` means the database could not send the request.
