# CliQ عبر JoPACC Sandbox — CarePlus

الدفع أكاديمي وتجريبي فقط. تمت قراءة المثال من `C:\Users\user\Downloads\Jopacc (2).zip` دون استخراجه أو تعديله، لأن مسار `C:\Users\user\Desktop\Jopacc\WebApplication1` غير موجود.

## الإعداد

- الإعدادات في قسم `JoPacc` في `appsettings.json`: `Enabled`, `BaseUrl`, `InitiationPath`, `ConfirmationPath`، دون أسرار. الافتراضي `Enabled=false`.
- يقبل الكود حصراً مضيف Sandbox الموجود في المثال ومساراته المحددة. التحويلات HTTP redirects معطلة. لا يوجد عنوان دفع إنتاجي.
- قاعدة جديدة: `database/CarePlus-Academic-Fresh.sql` تتضمن حقول Payment الجديدة. نسخة الاختبار `database/CarePlus-Academic-Test.sql` تستهدف Test فقط.
- قاعدة موجودة: ملف `database/JoPacc-Payment-Columns-Optional.sql` إضافة أربعة أعمدة nullable فقط، اختياري ويدوي. لم يُنفذ على CarePlusSystemDB. لا تُفعّل JoPacc على قاعدة قديمة قبل تجهيز الأعمدة. وضع التعطيل لا يحتاجها في الاستعلامات المالية العادية.
- لا يحتاج المثال مفتاح API. إذا تطلبه المزود لاحقاً، يجب إضافة دعمه بخادم التطبيق وحفظه في user-secrets، وليس JavaScript أو ملفات المشروع.

تشغيل على القاعدة التجريبية الموجودة بعد تثبيت السكربت، في PowerShell:

```powershell
$env:ASPNETCORE_ENVIRONMENT='Development'
$env:ConnectionStrings__CarePlusDatabase='Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;MultipleActiveResultSets=True'
$env:JoPacc__Enabled='true'
dotnet run --project CarePlus.Mvc.csproj --no-launch-profile --urls http://localhost:5134
```

للتشغيل بلا إنترنت، اجعل `JoPacc__Enabled='false'`. بعد إيقاف التطبيق احذف المتغيرات المؤقتة:

```powershell
Remove-Item Env:ConnectionStrings__CarePlusDatabase,Env:JoPacc__Enabled,Env:ASPNETCORE_ENVIRONMENT -ErrorAction SilentlyContinue
```

## العمليات والمبالغ

| الصفحة/العملية | مصدر المبلغ على الخادم |
|---|---|
| Profile/payment والرعاية المنزلية ومرافقة المستشفى | QuotedTotal × عمولة Care الفعلية، 20% وفق إعدادات المشروع الحالية؛ العربون هو العمولة نفسها |
| Book/Payment — المواعيد | Appointment.DepositAmount المحفوظ، دون تغيير نسبة المواعيد |
| Pharmacy/payment | عمولة Pharmacy الفعلية على إجمالي الطلب وفق نفس الإسقاط المالي الحالي |
| Store/Basket/confirmation | StoreOrder.TotalAmount المحفوظ بعد إنشاء الطلب؛ الدفع لا ينشئ طلباً ثانياً |
| AI subscription | لا توجد أسعار أو مدد افتراضية. يقرأ الخادم الخطط المعتمدة من `PayPal:AIPlans:{key}:PriceJod` و`DurationDays`؛ لا يتاح الدفع عند غياب الإعداد. لا يُفتح الاستخدام إلا بعد التحقق من PayPal capture على الخادم. |

الطلب من المتصفح يحتوي النوع ورقم العملية فقط، وللمساعد اسم الخطة. العملة JOD ثابتة على الخادم. لا تُرسل بيانات بطاقات. أزرار CliQ أُضيفت للتصميم الحالي مع إبقاء المسار التجريبي القديم؛ لا يدّعي أي منهما تسوية أو خصم أموال.

## الحالات والأمان

- `POST /api/payments/sandbox`: مصادقة Patient، antiforgery، ملكية، حالة قابلة للدفع، مهلة الدفع، ومبلغ قاعدة البيانات. تسلسل إنشاء السجلات داخل transaction يمنع إنشاء سجلين من النقر المزدوج.
- مفتاح `x-idempotency-key=careplus-sandbox-payment-{PaymentID}` ثابت لإعادة المحاولة. `GatewayEndToEnd=CP-SBX-{PaymentID}` محفوظ، إلى جانب messageId وinstructionId وGatewayStatus.
- `GET /api/payments/sandbox/{PaymentID}/status` يقبل رقم الدفع الداخلي فقط ويتحقق من مالكه. يحدث metadata فقط، ولا ينفذ تحصيلاً أو تأكيد حجز.
- `Accepted` يعرض «تم قبول طلب الدفع تجريبياً (Sandbox Accepted)». يبقى Payment.Status=Pending وPaidAt=NULL. لا تتحول الطلبات إلى مدفوعة، ولا تُحتسب إيرادات، ولا يُفعّل اشتراك.
- حتى أي حالة أخرى لا تتحول إلى Succeeded: لم تتوفر استجابة حقيقية أو وثيقة تسوية موثوقة تسمح بذلك. ConfirmationPath محجوز بالإعدادات ولا يُستدعى تلقائياً ولا يوجد endpoint لقبول JSON عشوائي أو اصطناع تأكيد.
- عند فشل الاتصال يبقى سجل Pending بنفس الرقم والمفتاح؛ GatewayStatus=ConnectionUnverified وتظهر Simulated. لا يُنشأ نجاح بديل لأن الطلب ربما وصل للمزود قبل انتهاء المهلة. عند التعطيل من البداية لا يُنشأ سجل دفع.
- أخطاء البوابة تُسجل في logs، والواجهة تستلم رسالة عامة فقط. الزر يُعطّل أثناء الإرسال. لا أسرار في المتصفح.
- إن تغير السعر بعد إصدار instruction، يُرفض استخدام السجل القديم بدلاً من تغيير المبلغ تحت نفس مفتاح idempotency. مراجعة/إلغاء instruction وتبديل خطة AI بعد بدء الدفع غير منفذين؛ لا يُنشأ دفع ثانٍ تلقائياً.

## نتائج فعلية — 2026-12-04

- إعادة إنشاء CarePlusSystemDB_Test فقط: 41 جدولاً، 58 علاقة، أربعة حقول Gateway. لم يُفتح اتصال إلى CarePlusSystemDB الحالية.
- 10 اختبارات fake HttpMessageHandler: صيغة الطلب، JOD، المبلغ، ثبات المفتاح، تحليل Accepted، status، حظر مضيف ومسار غير مسموحين، رفض endToEnd مزور، أخطاء HTTP، استجابة ناقصة، والتعطيل (بعض التحققات مجمعة داخل الحالة نفسها).
- 10 تحققات خدمة/SQL: مبلغ 60 ينتج عربون 12، حفظ المراجع دون تسوية، إعادة نفس السجل، الاستعلام، ملكية البدء والحالة، التعطيل، فشل الاتصال، إعادة المحاولة بنفس المفتاح، ورفض تغير السعر. gateway هنا وهمي عمداً؛ ليست استجابة JoPACC حقيقية. التنظيف تحقق: RemainingJoPaccFixtures=0.
- Playwright فعلي على Testing: أزرار الرعاية والمساعد والصيدلية والمواعيد والمتجر، مبالغ SQL، fallback، CSRF، عدم المصادقة وعدم ملكية المورد. التفاصيل في `tests/jopacc-browser-result.json`. fixtures الطلبات اختبارية مُدخلة مباشرة للاختبار؛ هذه اختبارات الدفع وليست إعادة اختبار إنشاء كل طلب من البداية.
- أول اختبار متصفح كشف metadata validation خاطئة على record DTO؛ نُقلت attributes إلى constructor parameters وأُعيد الاختبار. تعثر اختبار المتجر بسبب عدم انتظار flush لجلسة الاختبار، وصُحّح الاختبار.
- استدعاء JoPACC حقيقي واحد عبر نفس typed service بمبلغ Sandbox قدره 1 JOD: فشل `TaskCanceledException: The request was canceled due to the configured HttpClient.Timeout of 25 seconds elapsing.` لا توجد استجابة تثبت Accepted أو Settlement. سبب عدم وصول الاستجابة خارج مهلة الاتصال غير محسوم؛ لم نكرر الطلب الحقيقي.
- اختبارات الحساب/التحقق السابقة: 34 ناجحة، واختبارات Fetch/CSRF: 12 ناجحة. البناء النهائي موثق بنتيجة التنفيذ، وليس دليلاً على نجاح البوابة الخارجية.
- البناء النهائي للتطبيق ومشروع الاختبارات: 0 warnings و0 errors. نتيجة Playwright النهائية: 9 تحققات ناجحة والتنظيف ناجح. فحص SQL مستقل بعد كل الاختبارات: CareFixtures=0، PharmacyFixtures=0، StoreFixtures=0، AppointmentFixtures=0، PaymentFixtures=0، DraftFixtures=0. تم إيقاف مضيف Testing المؤقت؛ بقيت قاعدة Test مع بيانات seed الأساسية فقط، ولم تتغير إعدادات اتصال القاعدة الأصلية.

## الملفات المضافة أو المعدلة لهذه المهمة

الخادم والإعدادات:
- `Program.cs`
- `appsettings.json`
- `Models/WorkflowEntities.cs`
- `Data/CarePlusDbContext.Workflows.cs`
- `Services/FinancialProjectionService.cs`
- `Services/JoPaccPaymentService.cs` (جديد)
- `Services/SandboxCheckoutService.cs` (جديد)
- `Controllers/SandboxPaymentsController.cs` (جديد)

SQL وتوليده:
- `database/CarePlus-Academic-Fresh.sql`
- `database/CarePlus-Academic-Test.sql`
- `database/JoPacc-Payment-Columns-Optional.sql` (جديد؛ غير منفذ على الأصلية)
- `scripts/build-academic-database.ps1` (تحديث المولد حتى لا يحذف الأعمدة مستقبلاً)

الواجهة:
- `wwwroot/js/controllers/shared/sandbox-payments.js` (جديد)
- `wwwroot/js/controllers/elederly/deposit.js`
- `wwwroot/js/controllers/Profile/payment.js`
- `Views/Payment/index.cshtml`
- `Views/Profile/payment.cshtml`
- `Views/Pharmacy/payment.cshtml`
- `Views/Appointments/Payment/index.cshtml`
- `Views/Store/Basket/confirmation.cshtml`
- `Views/CareRequests/home-care.cshtml`
- `Views/CareRequests/hospital-companion.cshtml`

الاختبارات والتوثيق:
- `tests/BackendChecks/Program.cs`
- `tests/BackendChecks/JoPaccChecks.cs` (جديد)
- `tests/jopacc-browser.mjs` (جديد)
- `tests/jopacc-browser-result.json` (دليل التنفيذ)
- `tests/jopacc-browser.png` (لقطة اختبار)
- `docs/JoPACC-Sandbox-ar.md` (هذا الملف)

ملفات `.tmp/jopacc-host.*` سجلات تشغيل محلية فقط، وليست إعدادات اتصال أو أسراراً. بقيت القاعدة الأصلية والإعداد الأساسي لاتصالها دون تعديل.
