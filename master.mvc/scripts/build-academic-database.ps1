# Offline generator: reads repository files and assemblies only. No SQL connection is opened.
[CmdletBinding()]
param([string]$ApplicationOutput = 'bin/smtp-setup-check')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$schema=Get-Content (Join-Path $root 'docs/sql-schema.json') -Raw|ConvertFrom-Json
$asp=Get-ChildItem (Join-Path $env:ProgramFiles 'dotnet/shared/Microsoft.AspNetCore.App') -Directory|Where-Object{$_.Name -like '10.*'}|Sort-Object {[version]$_.Name} -Descending|Select-Object -First 1
if(-not $asp){throw 'ASP.NET Core 10 runtime is required. Run this generator using PowerShell 7 on .NET 10.'}
Get-ChildItem $asp.FullName -Filter '*.dll'|ForEach-Object{try{[void][Reflection.Assembly]::LoadFrom($_.FullName)}catch{}}
$output=Join-Path $root $ApplicationOutput
Get-ChildItem $output -Filter '*.dll'|Where-Object{$_.Name -ne 'CarePlus.Mvc.dll'}|ForEach-Object{try{[void][Reflection.Assembly]::LoadFrom($_.FullName)}catch{}}
[void][Reflection.Assembly]::LoadFrom((Join-Path $output 'CarePlus.Mvc.dll'))
$passwords=[CarePlus.Mvc.Services.AccountPasswordService]::new()
$hashes=1..5|ForEach-Object{$h=$passwords.Hash('Demo123!');if(-not $passwords.Verify('Demo123!',$h)){throw 'Seed hash verification failed.'};$h}
$lines=[Collections.Generic.List[string]]::new()
$lines.Add('SET XACT_ABORT ON; BEGIN TRY BEGIN TRANSACTION;')
$tables=@($schema.Columns|Group-Object Table)
foreach($table in $tables){
 $parts=[Collections.Generic.List[string]]::new()
 foreach($column in $table.Group){
  $type=$column.Type
  if($type -in @('nvarchar','nchar','varchar','char','varbinary','binary')){$length=if($column.MaxLength -eq -1){'max'}elseif($type -in @('nvarchar','nchar')){[string]($column.MaxLength/2)}else{[string]$column.MaxLength};$type+="($length)"}
  elseif($type -in @('decimal','numeric')){$type+="($($column.Precision),$($column.Scale))"}
  elseif($type -in @('datetime2','datetimeoffset','time')){$type+="($($column.Scale))"}
  $identity=if($column.Identity){' IDENTITY(1,1)'}else{''};$nullable=if($column.Nullable){' NULL'}else{' NOT NULL'};$default=if($column.Default){' DEFAULT '+$column.Default}else{''}
  $parts.Add("    [$($column.Column)] $type$identity$nullable$default")
 }
 if($table.Name -eq 'Payment'){
  foreach($name in @('GatewayMessageId','GatewayInstructionId','GatewayEndToEnd')){if($name -notin $table.Group.Column){$parts.Add("    [$name] nvarchar(160) NULL")}}
  if('GatewayStatus' -notin $table.Group.Column){$parts.Add('    [GatewayStatus] nvarchar(80) NULL')}
 }
 $pk=if($table.Name -eq 'CarePlusUserState'){'[UserID], [StateKey]'}else{'['+$table.Group[0].Column+']'}
 $parts.Add("    CONSTRAINT [PK_$($table.Name)] PRIMARY KEY ($pk)")
 $lines.Add("CREATE TABLE dbo.[$($table.Name)] (`n"+($parts -join ",`n")+"`n);")
}
# Every foreign key follows the existing application entity relationships. No cascaded deletes.
$targets=@{UserID='User';ActorUserID='User';PatientUserID='User';ProviderUserID='User';ReviewedByUserID='User';RoleID='Role';RequestedRoleID='Role';CategoryID='Category';ProductID='Product';CartID='Cart';CartItemID='CartItem';StoreOrderID='StoreOrder';PharmacyOrderID='PharmacyOrder';PharmacyID='Pharmacy';MedicineID='Medicine';PharmacyMedicineID='PharmacyMedicine';BatchID='InventoryBatch';DoctorID='DoctorProfile';NurseID='NurseProfile';PreferredNurseID='NurseProfile';SpecialtyID='Specialty';AddressID='Address';ApplicationID='ProfessionalApplication';AppointmentID='Appointment';CareRequestID='CareRequest';AssignmentID='CareAssignment';ConversationID='AIConversation';AIUsageID='AIUsage';PaymentID='Payment';CommissionRuleID='CommissionRule'}
foreach($table in $tables){foreach($column in $table.Group){if(-not $targets.ContainsKey($column.Column)){continue};$target=$targets[$column.Column];if($target -eq $table.Name){continue};$targetPk=($schema.Columns|Where-Object{$_.Table -eq $target}|Select-Object -First 1).Column
 $lines.Add("ALTER TABLE dbo.[$($table.Name)] ADD CONSTRAINT [FK_$($table.Name)_$($column.Column)] FOREIGN KEY ([$($column.Column)]) REFERENCES dbo.[$target] ([$targetPk]);")
 $lines.Add("CREATE INDEX [IX_$($table.Name)_$($column.Column)] ON dbo.[$($table.Name)] ([$($column.Column)]);")
}}
foreach($check in $schema.Checks){$table=$tables|Where-Object{$check.Name.StartsWith('CK_'+$_.Name+'_')}|Sort-Object {$_.Name.Length} -Descending|Select-Object -First 1;if(-not $table){throw "Unmapped CHECK: $($check.Name)"};$lines.Add("ALTER TABLE dbo.[$($table.Name)] ADD CONSTRAINT [$($check.Name)] CHECK $($check.Definition);")}
foreach($entry in @('Role:RoleName','User:Email','Category:CategoryName','Specialty:SpecialtyName','DoctorProfile:UserID','NurseProfile:UserID','Pharmacy:UserID','Cart:UserID','AIUsage:UserID','CartItem:CartID,ProductID','PharmacyMedicine:PharmacyID,MedicineID','DoctorSchedule:DoctorID,DayOfWeek','NurseSchedule:NurseID,DayOfWeek')){$pair=$entry.Split(':');$cols=($pair[1].Split(',')|ForEach-Object{"[$_]"}) -join ',';$lines.Add("CREATE UNIQUE INDEX [UQ_$($pair[0])_$($pair[1].Replace(',','_'))] ON dbo.[$($pair[0])] ($cols);")}
$lines.Add(@"
-- Academic demonstration only: all five accounts use Demo123! (hashed, never plaintext in User).
SET IDENTITY_INSERT dbo.[Role] ON;
INSERT dbo.[Role](RoleID,RoleName) VALUES(1,N'Patient'),(2,N'Doctor'),(3,N'Nurse'),(4,N'Pharmacy'),(5,N'Admin');
SET IDENTITY_INSERT dbo.[Role] OFF;
SET IDENTITY_INSERT dbo.[User] ON;
INSERT dbo.[User](UserID,RoleID,FullName,Email,PasswordHash,Phone,IsActive) VALUES
(1,1,N'Demo Patient','patient@careplus.test','$($hashes[0])','0790000001',1),
(2,2,N'Demo Doctor','doctor@careplus.test','$($hashes[1])','0790000002',1),
(3,3,N'Demo Nurse','nurse@careplus.test','$($hashes[2])','0790000003',1),
(4,4,N'Demo Pharmacy','pharmacy@careplus.test','$($hashes[3])','0790000004',1),
(5,5,N'Demo Administrator','admin@careplus.test','$($hashes[4])','0790000005',1);
SET IDENTITY_INSERT dbo.[User] OFF;
INSERT dbo.Specialty(SpecialtyName) VALUES(N'General Practitioner'),(N'Dentistry'),(N'Cardiology');
DECLARE @specialty INT=(SELECT MIN(SpecialtyID) FROM dbo.Specialty);
INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable) VALUES(2,@specialty,N'Demo Clinic',N'Demonstration address, Amman',30,1);
DECLARE @doctor INT=SCOPE_IDENTITY();
INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable) VALUES(3,N'Amman',20,1);
DECLARE @nurse INT=SCOPE_IDENTITY();
INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive) VALUES(4,N'Demo Pharmacy',N'Demonstration address, Amman',1,1);
DECLARE @pharmacy INT=SCOPE_IDENTITY();
INSERT dbo.DoctorSchedule(DoctorID,DayOfWeek,StartTime,EndTime) SELECT @doctor,day,'08:00','20:00' FROM(VALUES(1),(2),(3),(4),(5),(6),(7))d(day);
INSERT dbo.NurseSchedule(NurseID,DayOfWeek,StartTime,EndTime) SELECT @nurse,day,'08:00','20:00' FROM(VALUES(1),(2),(3),(4),(5),(6),(7))d(day);
INSERT dbo.CareService(ServiceName,Description,IsActive) VALUES(N'Home Nursing Visit',N'Academic demo home care',1),(N'Companion Care Visit',N'Academic demo companion care',1);
INSERT dbo.CarePlusUserProfile(UserID,Details) VALUES(1,N'{}'),(2,N'{"specialty":"General Practitioner","experience":5}'),(3,N'{}'),(4,N'{}'),(5,N'{}');
UPDATE dbo.CarePlusUserProfile SET Details=(SELECT 5 experience,N'Home nursing' specialty,JSON_QUERY((SELECT CareServiceID id FROM dbo.CareService FOR JSON PATH)) careServices FOR JSON PATH,WITHOUT_ARRAY_WRAPPER) WHERE UserID=3;
DECLARE @serviceIds NVARCHAR(MAX)=(SELECT '['+STRING_AGG(CONVERT(varchar(12),CareServiceID),',')+']' FROM dbo.CareService);
UPDATE dbo.CarePlusUserProfile SET Details=JSON_MODIFY(Details,'$.careServiceIds',JSON_QUERY(@serviceIds)) WHERE UserID=3;
INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,UniversityName,GraduationYear,LicenseNumber,LicenseExpiresAt,ReviewedByUserID,ReviewedAt,SubmittedAt)
SELECT UserID,RoleID,N'Approved',N'Demo College',2020,N'DEMO-ONLY-'+CONVERT(varchar(10),UserID),DATEADD(year,2,CAST(SYSUTCDATETIME() AS date)),5,SYSUTCDATETIME(),SYSUTCDATETIME() FROM dbo.[User] WHERE UserID IN(2,3,4);
INSERT dbo.CommissionRule(ServiceType,RatePercent,EffectiveFrom,IsActive) VALUES(N'Care',20,SYSUTCDATETIME(),1),(N'Appointment',10,SYSUTCDATETIME(),1),(N'Pharmacy',10,SYSUTCDATETIME(),1),(N'Store',0,SYSUTCDATETIME(),1);
INSERT dbo.Category(CategoryName) VALUES(N'Medical Devices'),(N'First Aid');
DECLARE @category INT=(SELECT MIN(CategoryID) FROM dbo.Category);
INSERT dbo.Product(CategoryID,ProductName,Description,UnitPrice,StockQuantity,IsActive) VALUES(@category,N'Demo digital thermometer',N'Academic test catalogue item',7.5,50,1),(@category,N'Demo first-aid kit',N'Academic test catalogue item',12,30,1);
INSERT dbo.Medicine(MedicineName,Strength,DosageForm,IsActive) VALUES(N'Paracetamol',N'500 mg',N'Tablet',1);
DECLARE @medicine INT=SCOPE_IDENTITY();
INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed) VALUES(@pharmacy,@medicine,2.5,1);
DECLARE @listing INT=SCOPE_IDENTITY();
INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable) VALUES(@listing,N'DEMO-BATCH',DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),100);
INSERT dbo.Address(UserID,AddressLabel,City,Area,Street,IsDefault) VALUES(1,N'Demo address',N'Amman',N'Demo area',N'Demo street',1);
INSERT dbo.Notification(UserID,Title,Message,IsRead) SELECT UserID,N'Welcome to CarePlus',N'Academic demonstration account. No real payments or verified professional documents are included.',0 FROM dbo.[User];
COMMIT TRANSACTION;
END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK TRANSACTION; THROW; END CATCH;
"@)
$body=($lines -join "`n").Replace("'","''")
@"
-- CarePlus academic fresh-install database. Generated offline from docs/sql-schema.json.
-- Run the WHOLE FILE in SSMS (F5). This is not a migration for an existing database.
-- Refuses to run if the target database already exists. Never drops or resets a database.
-- SQL Server 2017+; five public demonstration accounts, password Demo123!.
USE [master];
SET NOCOUNT ON;
DECLARE @DatabaseName sysname=N'CarePlusSystemDB';
IF DB_ID(@DatabaseName) IS NOT NULL
BEGIN
    THROW 51000, 'Target database already exists. Nothing was changed. Choose a NEW database name and update the application connection string.', 1;
END
ELSE
BEGIN
    DECLARE @CreateSql nvarchar(max)=N'CREATE DATABASE '+QUOTENAME(@DatabaseName)+N' COLLATE SQL_Latin1_General_CP1_CI_AS;';
    EXEC sys.sp_executesql @CreateSql;
    DECLARE @SetupSql nvarchar(max)=N'USE '+QUOTENAME(@DatabaseName)+N';
$body';
    EXEC sys.sp_executesql @SetupSql;
    PRINT 'Academic database created. Do not run Update-Database against this baseline.';
END;
"@
