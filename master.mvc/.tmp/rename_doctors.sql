SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME()<>N'CarePlusSystemDB' THROW 51000,'Unexpected database.',1;
BEGIN TRANSACTION;
DECLARE @Names TABLE(SpecialtyID int, N tinyint, FirstName nvarchar(30), LastName nvarchar(30));
INSERT @Names VALUES
(1,1,'Ahmad','Haddad'),(1,2,'Omar','Haddad'),(1,3,'Yazan','Haddad'),(1,4,'Laith','Haddad'),(1,5,'Zaid','Haddad'),(1,6,'Hamza','Haddad'),(1,7,'Kareem','Haddad'),(1,8,'Sami','Haddad'),(1,9,'Tareq','Haddad'),
(2,1,'Fadi','Haddad'),(2,2,'Basel','Haddad'),(2,3,'Rami','Haddad'),(2,4,'Nasser','Haddad'),(2,5,'Bilal','Haddad'),(2,6,'Mazen','Haddad'),(2,7,'Ayman','Haddad'),(2,8,'Hani','Haddad'),(2,9,'Jad','Haddad'),
(7,1,'Amjad','Haddad'),(7,2,'Ibrahim','Haddad'),(7,3,'Khaled','Haddad'),(7,4,'Nabil','Haddad'),(7,5,'Saleh','Haddad'),(7,6,'Muath','Haddad'),(7,7,'Rakan','Haddad'),(7,8,'Hisham','Haddad'),(7,9,'Fares','Haddad'),
(9,1,'Anas','Khoury'),(9,2,'Saif','Khoury'),(9,3,'Adnan','Khoury'),(9,4,'Ahmad','Khoury'),(9,5,'Omar','Khoury'),(9,6,'Yazan','Khoury'),(9,7,'Laith','Khoury'),(9,8,'Zaid','Khoury'),(9,9,'Hamza','Khoury'),
(8,1,'Kareem','Khoury'),(8,2,'Sami','Khoury'),(8,3,'Tareq','Khoury'),(8,4,'Fadi','Khoury'),(8,5,'Basel','Khoury'),(8,6,'Rami','Khoury'),(8,7,'Nasser','Khoury'),(8,8,'Bilal','Khoury'),(8,9,'Mazen','Khoury'),
(4,1,'Ayman','Khoury'),(4,2,'Hani','Khoury'),(4,3,'Jad','Khoury'),(4,4,'Amjad','Khoury'),(4,5,'Ibrahim','Khoury'),(4,6,'Khaled','Khoury'),(4,7,'Nabil','Khoury'),(4,8,'Saleh','Khoury'),(4,9,'Muath','Khoury'),
(5,1,'Rakan','Khoury'),(5,2,'Hisham','Khoury'),(5,3,'Fares','Khoury'),(5,4,'Anas','Khoury'),(5,5,'Saif','Khoury'),(5,6,'Adnan','Khoury'),(5,7,'Ahmad','Qasem'),(5,8,'Omar','Qasem'),(5,9,'Yazan','Qasem'),
(6,1,'Laith','Qasem'),(6,2,'Zaid','Qasem'),(6,3,'Hamza','Qasem'),(6,4,'Kareem','Qasem'),(6,5,'Sami','Qasem'),(6,6,'Tareq','Qasem'),(6,7,'Fadi','Qasem'),(6,8,'Basel','Qasem'),(6,9,'Rami','Qasem'),
(3,1,'Nasser','Qasem'),(3,2,'Bilal','Qasem'),(3,3,'Mazen','Qasem'),(3,4,'Ayman','Qasem'),(3,5,'Hani','Qasem'),(3,6,'Jad','Qasem'),(3,7,'Amjad','Qasem'),(3,8,'Ibrahim','Qasem'),(3,9,'Khaled','Qasem'),
(10,1,'Nabil','Qasem'),(10,2,'Saleh','Qasem'),(10,3,'Muath','Qasem'),(10,4,'Rakan','Qasem'),(10,5,'Hisham','Qasem'),(10,6,'Fares','Qasem'),(10,7,'Anas','Qasem'),(10,8,'Saif','Qasem'),(10,9,'Adnan','Qasem');
IF (SELECT COUNT(*) FROM @Names)<>90 THROW 51001,'Expected 90 name mappings.',1;
IF EXISTS(SELECT 1 FROM @Names n JOIN dbo.[User] target ON target.Email=LOWER(n.FirstName+N'.'+n.LastName+N'@example.test') WHERE target.Email NOT LIKE 'doctor.%') THROW 51002,'Target email already belongs to another account.',1;
UPDATE u SET FullName=N'Dr. '+n.FirstName+N' '+n.LastName,Email=LOWER(n.FirstName+N'.'+n.LastName+N'@example.test')
FROM @Names n JOIN dbo.Specialty s ON s.SpecialtyID=n.SpecialtyID JOIN dbo.DoctorProfile d ON d.SpecialtyID=s.SpecialtyID JOIN dbo.[User] u ON u.UserID=d.UserID
WHERE u.Email='doctor.'+LOWER(REPLACE(s.SpecialtyName,N' ',N'.'))+'.'+RIGHT(LEFT(u.Email,LEN(u.Email)-LEN('@example.test')),2)+'@example.test';
IF @@ROWCOUNT<>90 THROW 51003,'Expected 90 account updates.',1;
COMMIT TRANSACTION;
SELECT TOP(10) FullName,Email FROM dbo.[User] WHERE Email LIKE '%@example.test' AND FullName LIKE N'Dr.%' ORDER BY Email;
