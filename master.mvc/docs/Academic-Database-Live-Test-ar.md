# فحص قاعدة التسليم الأكاديمي — 2026-12-03

## العزل

- أُنشئ database/CarePlus-Academic-Test.sql كنسخة من ملف الإنشاء مع تغيير متغير اسم القاعدة إلى CarePlusSystemDB_Test فقط.
- اتصال الإنشاء وإعادة الإنشاء كان بقاعدة master، وفحوصات البيانات بقاعدة CarePlusSystemDB_Test فقط. لم يُستخدم اتصال CarePlusSystemDB الحالية.
- أُعيد إنشاء القاعدة التجريبية مرتين أثناء تصحيح طريقة الاختبار؛ الحذف اقتصر على الاسم الحرفي CarePlusSystemDB_Test.
- نسخة التطبيق: Testing على http://127.0.0.1:5131. الاتصال مُرر بمتغير بيئة للعملية الفرعية ConnectionStrings__CarePlusDatabase، ولم يُعدل appsettings.json أو user-secrets أو إعداد Windows الدائم.
- انتهى الاختبار وأُوقفت عملية التطبيق 36480. الاتصال المؤقت انتهى معها. بقيت القاعدة التجريبية لمراجعة النتائج، وفيها بيانات seed وحجز تجريبي وطلب رعاية وسلة المريض التجريبي.

## النتائج المثبتة

| الفحص | النتيجة والطريقة |
|---|---|
| تنفيذ SQL من الصفر | PASS على SQL Server المحلي |
| الجداول | PASS: 41 من sys.tables |
| العلاقات | PASS: 58 من sys.foreign_keys |
| الحسابات | PASS: الحسابات الخمسة والأدوار وحالة النشاط من SQL |
| Patient login | PASS: نموذج Login الحقيقي في Chromium باستخدام Demo123! |
| Doctor login | PASS: نموذج Login الحقيقي في Chromium باستخدام Demo123! |
| Nurse login | PASS: نموذج Login الحقيقي في Chromium باستخدام Demo123! |
| Pharmacy login | PASS: نموذج Login الحقيقي في Chromium باستخدام Demo123! |
| Admin login | PASS: نموذج Login الحقيقي في Chromium باستخدام Demo123! |
| الطبيب | PASS: bootstrap من SQL وظهور Demo Doctor ضمن خيارات صفحة الحجز الأصلية |
| حجز موعد | PASS: API المصادق عليه، وقت متاح فعلياً، وحفظ سجل Appointment للمريض 1 في SQL |
| طلب رعاية | PASS: API يعرض Demo Nurse مؤهلاً، ثم إنشاء الطلب وحفظ PreferredNurseID=1 وQuotedTotal=40 لساعتين |
| بحث صيدلية | PASS: Paracetamol وAmman يعيدان Demo Pharmacy من بيانات seed |
| السلة | PASS: AddToCart مع ConfirmationToken المعتاد وGetCart؛ SQL أكد عنصرين من المنتج 1 في careplusCart ضمن CarePlusUserState |
| البناء | PASS: صفر تحذيرات وصفر أخطاء |

الفحوصات النهائية في tests/academic-db-live-result.json: 12 نتيجة PASS.

## التعثرات وحدود الاختبار

1. أول محاولة استدعت AIActionRegistry باسم SearchDoctors؛ أعاد التطبيق `This action is not yet connected to an execution handler.` هذا قصور في منفذ AI الحالي وليس خطأ في SQL. لم يُغير backend لأن الطلب هنا يتعلق بفحص سكربت القاعدة. استُخدمت صفحة الحجز الأصلية لجلب الطبيب، ونجحت.
2. أول فحص للسلة لم ينفذ التأكيد المطلوب. صُحح الاختبار ليطلب ConfirmationToken ويرسله عبر المسار المعتاد، ثم نجح على قاعدة جديدة نظيفة.
3. لم يظهر خطأ SQL يستلزم تعديل بنية أو seed النسخة التجريبية. اختلاف ملف SQL التجريبي عن الأساسي هو اسم القاعدة فقط.
4. فحص الدخول واختيار الطبيب كان بالمتصفح. إنشاء الموعد وطلب الرعاية وبحث الصيدلية والسلة نُفذت عبر HTTP API المصادق عليه باستخدام Playwright، وليست كلها نقرات forms نهائية. حفظ الموعد والرعاية والسلة تحقق أيضاً في SQL.
5. لم يُختبر توليد جواب MedGemma أو SMTP أو دفع حقيقي. لم تُختلق نتائجها.
6. جدول CartItem بقي خالياً: مسار AI للسلة الحالي يحفظ محتواها في CarePlusUserState قبل checkout، وقد جرى التحقق من JSON المحفوظ. لم يُختبر checkout في هذا الطلب.

## الملفات

أضيفت: database/CarePlus-Academic-Test.sql، tests/academic-db-live.mjs، tests/academic-db-live-result.json، docs/Academic-Database-Live-Test-ar.md.

لم تُعدّل ملفات التطبيق أو السكربت الأساسي أو appsettings.json أو user-secrets. لإعادة الاختبار، يجب إعادة تجهيز قاعدة CarePlusSystemDB_Test نظيفة وتشغيل مضيف Testing باتصال تجريبي فقط؛ ملف الاختبار مصمم للـseed الجديد وليس لإعادة إنشاء حجز الوقت نفسه فوق النتائج السابقة.
