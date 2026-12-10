# تفعيل Gmail لاستعادة كلمة المرور

هذه الخدمة لاستعادة كلمة المرور فقط؛ إشعارات التطبيق لا ترسل إيميلات. لا توجد migrations أو تغييرات على قاعدة البيانات.

## إنشاء App Password

1. فعّل التحقق بخطوتين في حساب Google الذي سيرسل البريد.
2. افتح https://myaccount.google.com/apppasswords وأنشئ App Password باسم CarePlus.
3. استخدم كلمة مرور التطبيق الناتجة، وليس كلمة مرور Gmail العادية. لا ترسلها في المحادثة أو تضعها في المصدر. إذا لم يظهر الخيار، راجع قيود حسابك في صفحة مساعدة Google.

المصدر: https://support.google.com/mail/answer/185833?hl=ar
إعدادات SMTP: https://developers.google.com/workspace/gmail/imap/imap-smtp

## الإعداد على جهازك

الطريقة الأسهل: افتح PowerShell في مجلد المشروع وشغّل:

```powershell
.\scripts\setup-smtp.ps1
.\scripts\test-smtp.ps1
```

الأول يطلب بريد Gmail وكلمة مرور التطبيق بإدخال مخفي وعنوان الموقع المقترح من launchSettings.json. الثاني يطلب عنوان مستلم تجريبي ويجرب الإرسال الفعلي دون تعديل أي حساب أو قاعدة بيانات. لا يوجد مستلم ثابت في خدمة الاستعادة؛ تستخدم بريد الحساب الموجود والنشط الذي أدخله المستخدم. فشل الاختبار يعيد exit code 1، ونجاحه يعني قبول SMTP للرسالة؛ تأكد من وصولها في Inbox أو Spam.

لفحص الإعدادات دون إرسال بريد:

```powershell
.\scripts\setup-smtp.ps1 -ShowDefaults
.\scripts\test-smtp.ps1 -ValidateOnly
```

كلمة المرور لا تُكتب في أي ملف داخل المشروع ولا تُطبع أو توضع في arguments للأوامر. تُحفظ في ملف user-secrets خارج المشروع فقط؛ هذا ضروري حتى يستطيع التطبيق قراءتها بعد إعادة التشغيل.

الأوامر التالية بديل يدوي للسكريبت:

من PowerShell داخل مجلد المشروع:

```powershell
dotnet user-secrets set "Smtp:Host" "smtp.gmail.com"
dotnet user-secrets set "Smtp:Port" "587"
dotnet user-secrets set "Smtp:Username" "YOUR-GMAIL@gmail.com"
dotnet user-secrets set "Smtp:FromAddress" "YOUR-GMAIL@gmail.com"
dotnet user-secrets set "Smtp:FromName" "CarePlus"
dotnet user-secrets set "RecoveryBaseUrl" "http://localhost:5000"
```

أدخل App Password بشكل مخفي، ثم مررها إلى user-secrets عبر stdin بدلاً من كتابة القيمة في سجل الأوامر:

```powershell
$smtpSecret = Read-Host "Gmail App Password" -AsSecureString
$smtpCredential = [System.Net.NetworkCredential]::new('', $smtpSecret)
@{ Smtp = @{ Password = $smtpCredential.Password.Replace(' ', '') } } | ConvertTo-Json -Depth 3 | dotnet user-secrets set
Remove-Variable smtpSecret, smtpCredential
```

UserSecretsId معرف مسبقاً في ملف المشروع، لذلك لا تحتاج `user-secrets init`. القيم تُحفظ خارج المشروع على جهاز Windows؛ user-secrets مخصص للتطوير وليس مخزناً مشفراً للأسرار.

شغّل التطبيق في Development لتحميل user-secrets تلقائياً:

```powershell
dotnet run --project CarePlus.Mvc.csproj
```

افتح Forgot Password واستخدم بريد حساب نشط موجود في CarePlusSystemDB. الرابط صالح لمدة 20 دقيقة ولمرة واحدة. `RecoveryBaseUrl` يجب أن يكون عنوان CarePlus الذي يستطيع المستلم فتحه؛ localhost يعمل فقط على جهاز التطبيق.

## عند عدم توفر البريد

- إعدادات SMTP الفارغة أو غير المكتملة: يُحفظ الرابط في `App_Data/reset-links.local.txt`.
- فشل SMTP أو انتهاء مهلة 15 ثانية: يُسجل نوع الخطأ دون كلمة المرور أو الرابط، ثم يحاول الحفظ المحلي.
- الواجهة تعرض رسالة عامة موحدة؛ لا تكشف وجود الحساب أو تفاصيل فشل البريد.
- ملف الروابط خاص وحساس، لا تنشره ولا ترفعه للمستودع أو تسلمه ضمن ملفات عامة.
- على جهاز اللجنة، غياب user-secrets يُعيد الحفظ المحلي تلقائياً. يجب أن يملك التطبيق صلاحية الكتابة في App_Data.
- SmtpClient يستخدم STARTTLS على 587؛ لا تستخدم 465 معه.

لا تدّعِ نجاح التسليم الفعلي قبل إدخال إعداداتك وتجربة وصول الرسالة لصندوق البريد.
