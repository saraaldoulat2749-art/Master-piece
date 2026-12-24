# تسجيل الدخول باستخدام Google

يعتمد المشروع على OpenID Connect في الخادم. يستخدم `sub` معرّفًا ثابتًا للربط، ويقبل إنشاء الحساب أو ربطه بالبريد بعد تأكيد Google له. يتطلب ربط حساب موجود إدخال كلمة مرور ذلك الحساب. التسجيل الجديد ينشئ حساب مريض بعد إدخال الاسم والهاتف.

## إعداد Google Cloud

1. افتح [Google Auth Platform](https://console.cloud.google.com/auth/overview) واختر مشروعك. أكمل إعداد Branding وAudience. عند استخدام وضع الاختبار أضف حسابات الاختبار من Audience حسب إعدادات المشروع.
2. من [Clients](https://console.cloud.google.com/auth/clients) أنشئ OAuth client من نوع **Web application**.
3. أضف عنوان إعادة التوجيه المطابق للعنوان الذي تشغّل عليه التطبيق. المنفذ المستخدم حاليًا هو `http://localhost:5189/signin-google`، وملف التشغيل `CarePlus Sandbox` يستخدم `http://localhost:5187/signin-google`.
4. احتفظ بـ Client ID وClient Secret في مكان آمن. لا تضع السر في المستودع أو المحادثات.

## إعداد المشروع محليًا

يمكنك تشغيل [معالج الإعداد](../scripts/setup-google-signin.ps1) من مجلد المشروع. يطلب المعرّف والسر محليًا ويخفي إدخال السر.

```powershell
.\scripts\setup-google-signin.ps1
```

إذا كان Client ID محفوظًا مسبقًا، أدخل السر فقط باستخدام `.\scripts\setup-google-signin.ps1 -SecretOnly`.

أو استخدم الأوامر اليدوية التالية.

من مجلد المشروع، استبدل قيمة المعرّف محليًا، وأدخل السر في مطالبة PowerShell المخفية.

```powershell
dotnet user-secrets set "Authentication:Google:ClientId" "<GOOGLE_CLIENT_ID>" --project .\CarePlus.Mvc.csproj
$secret = Read-Host "Google Client Secret" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    @{ Authentication = @{ Google = @{ ClientSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } } } |
        ConvertTo-Json -Depth 4 -Compress |
        dotnet user-secrets set --project .\CarePlus.Mvc.csproj
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $secret.Dispose()
    Remove-Variable secret, ptr
}
```

تُقرأ User Secrets تلقائيًا في بيئة Development. يحفظها .NET محليًا خارج المستودع، وهي غير مشفرة. في الإنتاج استخدم مخزن أسرار الخادم أو متغيري البيئة `Authentication__Google__ClientId` و`Authentication__Google__ClientSecret` مع HTTPS.

نفّذ [Google-SignIn.sql](../database/Google-SignIn.sql) على قاعدة التطبيق عند نشر التغيير. السكربت إضافي وقابل لإعادة التشغيل. إذا كان التسجيل مغلقًا اضبط `Registration:Enabled` على `false`.

## التجربة

أعد تشغيل التطبيق وافتح `/Auth/Login`.

- اختر حساب Google ببريد غير مسجل، ثم أدخل الاسم ورقم هاتف يبدأ بـ 07. بعد الإنشاء، أعد تسجيل الدخول باستخدام الحساب نفسه.
- جرّب بريدًا مسجلًا مسبقًا. أدخل كلمة مرور الموقع في شاشة الربط. كلمة المرور الخاطئة لا تربط الحساب. بعد الربط يكفي اختيار حساب Google نفسه.
- يظل تسجيل الدخول بكلمة المرور واستعادتها متاحين. الحسابات المهنية الموجودة تحتفظ بأدوارها وشروط اعتمادها.

للمزيد من التفاصيل راجع [توثيق Google](https://developers.google.com/identity/openid-connect/openid-connect) و[توثيق Microsoft للأسرار المحلية](https://learn.microsoft.com/aspnet/core/security/app-secrets?view=aspnetcore-10.0).
