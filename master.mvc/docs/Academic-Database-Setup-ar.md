# تشغيل CarePlus للتسليم الأكاديمي من الصفر

## الجداول المستثناة من EF migrations

عددها **32 جدولاً** حسب `Data/CarePlusDbContext.cs` و`Data/CarePlusDbContext.Workflows.cs`:

| الجداول |
|---|
| ActivityLog |
| Address |
| AIConversation |
| AIMessage |
| AIUsage |
| Appointment |
| CareAssignment |
| CarePlusPasswordReset |
| CarePlusUserProfile |
| CarePlusUserState |
| CareRequest |
| CareService |
| CareVisit |
| Commission |
| CommissionRule |
| DoctorProfile |
| DoctorSchedule |
| DoctorTimeOff |
| Document |
| InventoryBatch |
| Medicine |
| Notification |
| NurseProfile |
| NurseSchedule |
| Payment |
| Pharmacy |
| PharmacyMedicine |
| PharmacyOrder |
| PharmacyOrderItem |
| ProductImage |
| ProfessionalApplication |
| Specialty |

`ExcludeFromMigrations()` يمنع EF من توليد إنشاء/تعديل هذه الجداول؛ لا يمنع استخدام الجداول الموجودة للقراءة والكتابة.

## كيف أُنشئت الجداول الحالية؟

- migrations الموجودة تنشئ الجداول الأساسية مثل Role وUser وCategory وProduct وCart وCartItem وStoreOrder وStoreOrderItem وتضيف بعض بياناتها.
- `docs/native-backend-status.txt` يذكر أن CarePlusUserState وCarePlusUserProfile وCarePlusPasswordReset كانت تُدار سابقاً خارج EF، والخريطة الحالية تشير إلى النظام القديم `user_cycle.py`.
- **غير مؤكد:** لا يوجد دليل كافٍ في الملفات الحالية يحدد السكربت أو التاريخ الفعلي الذي أنشأ بقية الجداول المستثناة على الجهاز الحالي. لم تُستعلم القاعدة الحالية في هذا العمل.
- قبل هذه الإضافة لم يوجد ملف `.sql` كامل لإنشاء النظام في المشروع الحالي. يوجد `docs/sql-schema.json`، وهو وصف محفوظ للأعمدة وقيود CHECK، وليس سكربت SQL قابلاً للتنفيذ. ولا يتضمن قائمة المفاتيح الخارجية والفهارس الأصلية.
- الملف الجديد `database/CarePlus-Academic-Fresh.sql` يبني مخططاً متوافقاً مع الأعمدة المحفوظة وعلاقات التطبيق. أعيد تعريف PK وFK والفهارس من استعمالات الكيانات؛ لا نزعم أنها نسخة حرفية من أسماء وفهارس القاعدة الأصلية غير الموثقة.

## المطلوب تثبيته على جهاز اللجنة

1. Visual Studio مع دعم ASP.NET Core و.NET 10 SDK.
2. SQL Server Developer أو Express، وSQL Server Management Studio (SSMS). SSMS وحده لا يحتوي محرك قاعدة البيانات.
3. اتصال إنترنت أول مرة لاستعادة حزم NuGet.
4. لاختبار AI فقط: Ollama ونموذج `medgemma1.5:4b`. غيابه لا يلغي إمكانية تشغيل بقية الصفحات؛ استجابات AI الطبية لن تعمل بدونه.

## التشغيل بدون Terminal

1. افتح SSMS واتصل بمحرك SQL Server باستخدام Windows Authentication.
2. من **File → Open → File** افتح `database/CarePlus-Academic-Fresh.sql`.
3. اسم القاعدة المستهدفة في أول الملف هو `CarePlusSystemDB`. السكربت مصمم **لقاعدة جديدة فقط**. إذا كان الاسم موجوداً فسيتوقف دون تعديلها. لا تحذف القاعدة الموجودة؛ لتجربة نسخة ثانية غيّر فقط متغير `@DatabaseName` إلى اسم جديد، مثلاً `CarePlusAcademicDemo`.
4. شغّل **الملف كاملاً** بزر Execute أو F5. لا تحدد جزءاً منه. يحتاج الحساب صلاحية إنشاء قاعدة بيانات.
5. افتح ملف `CarePlus.Mvc.csproj` في Visual Studio. انتظر انتهاء NuGet Restore.
6. افتح `appsettings.json` في المحرر وتحقق من ConnectionStrings → CarePlusDatabase. إذا كان SQL Server محلياً افتراضياً واسم القاعدة CarePlusSystemDB فلا يلزم تغيير الإعداد الحالي. إذا استخدمت Express مثلاً يصبح Server هو `localhost\\SQLEXPRESS` داخل نص JSON؛ وإذا اخترت اسماً جديداً غيّر Database ليتطابق معه.
7. مثال JSON لاتصال Express:

   ```json
   "CarePlusDatabase": "Server=localhost\\SQLEXPRESS;Database=CarePlusSystemDB;Trusted_Connection=True;MultipleActiveResultSets=True;TrustServerCertificate=True"
   ```

8. اختر بروفايل **CarePlus.Mvc** واضغط F5 أو الزر الأخضر لتشغيل التطبيق. عنوان البروفايل الحالي `http://localhost:5000`. شغّل نسخة واحدة حتى لا يتعارض المنفذ.
9. سجل الدخول بأحد حسابات الجدول التالي.

**لا تشغّل Update-Database على هذه القاعدة الأكاديمية:** هذا baseline مستقل يغطي الجداول كلها، ولا يضيف سجلات وهمية إلى `__EFMigrationsHistory`. migrations القديمة تتوقع إنشاء بعض الجداول التي أنشأها السكربت بالفعل.

## حسابات التجربة

| الدور | البريد | كلمة المرور |
|---|---|---|
| Patient | patient@careplus.test | Demo123! |
| Doctor | doctor@careplus.test | Demo123! |
| Nurse | nurse@careplus.test | Demo123! |
| Pharmacy | pharmacy@careplus.test | Demo123! |
| Admin | admin@careplus.test | Demo123! |

- هذه بيانات عرض معلنة وليست حسابات أو كلمات مرور حقيقية. عناوين `.test` لا تستقبل بريداً حقيقياً.
- عمود PasswordHash يحتوي خمسة hashes مستقلة من `AccountPasswordService.Hash()` (ASP.NET Core Identity)، وقد جرى التحقق منها بواسطة `Verify()`. كلمة Demo123! موثقة للتجربة فقط، ولا تُحفظ كنص كلمة مرور في جدول User.
- الحسابات المهنية الثلاثة لها ProfessionalApplication تجريبي Approved، ملف مهني صحيح وجدول 08:00–20:00 لكل أيام الأسبوع. تراخيصها التجريبية تنتهي بعد سنتين من تشغيل السكربت.
- الممرض مرتبط بالخدمتين الموجودتين في صفحات الحجز: Home Nursing Visit وCompanion Care Visit، بسعر 20 ديناراً للساعة. عمولة Care الافتراضية 20%.
- الطبيب سعره 30 ديناراً، وتوجد منتجات ومخزون دوائي تجريبي تنتهي صلاحيته بعد سنة. لا توجد مدفوعات ناجحة أو وصفات معتمدة أو مستندات تراخيص مزيفة ضمن seed.
- لا توجد حجوزات مسبقة؛ اختر موعداً مستقبلياً داخل الدوام لاختبار الحجز.
- القاعدة تضم CarePlusWebSession أيضاً لأنه موجود بوصف المخطط القديم؛ المصادقة الحالية تستخدم cookies ولا تعتمد عليه.

## البريد والملفات

- SMTP اختياري؛ غياب إعداداته يعيد استعادة كلمة المرور إلى `App_Data/reset-links.local.txt` وفق التنفيذ الأكاديمي الحالي. لا تنسخ user-secrets أو بيانات Gmail الحقيقية ضمن التسليم.
- الملفات المرفوعة تُحفظ محلياً في App_Data/Documents. لا توجد مستندات مستخدمين حقيقية ضمن السكربت.
- يسمح التطبيق للطلبة بتجربة workflows، لكن لا يوجد مزود دفع حقيقي معتمد ضمن التسليم.

## حدود التحقق

تم توليد السكربت وفحص تغطية الجداول والأعمدة والمفاتيح وقيود CHECK والتحقق من hashes **دون أي اتصال بالقاعدة الحالية**. لم يُنفذ CREATE DATABASE أو أي SQL على SQL Server بناءً على طلبك؛ لذلك نجاح التنفيذ الفعلي على محرك جديد لم يُثبت في هذه الجولة. إذا فشل إنشاء الجداول، تُلغى معاملتها وتبقى قاعدة جديدة فارغة؛ لا يحذف السكربت أي قاعدة تلقائياً.

## إعادة توليد السكربت لاحقاً (اختياري للمطور)

`scripts/build-academic-database.ps1` مولّد غير متصل بقاعدة البيانات. يحتاج PowerShell 7 المتوافق مع .NET 10 ونسخة مبنية من التطبيق؛ افتراضياً يقرأ bin/smtp-setup-check، ويمكن تمرير ApplicationOutput لمسار بناء آخر. يطبع SQL فقط ولا ينفذه ولا يعدل قاعدة البيانات. اللجنة تحتاج ملف SQL الجاهز فقط ولا تحتاج تشغيل المولّد.

## الملفات المضافة فقط

- database/CarePlus-Academic-Fresh.sql
- scripts/build-academic-database.ps1
- docs/Academic-Database-Setup-ar.md

لم تُعدّل ملفات التطبيق أو migrations أو القاعدة الحالية ضمن هذا الطلب.
