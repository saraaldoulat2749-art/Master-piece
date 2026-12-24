-- CarePlus academic fresh-install database. Generated offline from docs/sql-schema.json.
-- Run the WHOLE FILE in SSMS (F5). This is not a migration for an existing database.
-- Refuses to run if the target database already exists. Never drops or resets a database.
-- SQL Server 2017+; five public demonstration accounts, password Demo123!.
USE [master];
SET NOCOUNT ON;
DECLARE @DatabaseName sysname=N'CarePlusSystemDB_Test';
IF DB_ID(@DatabaseName) IS NOT NULL
BEGIN
    THROW 51000, 'Target database already exists. Nothing was changed. Choose a NEW database name and update the application connection string.', 1;
END
ELSE
BEGIN
    DECLARE @CreateSql nvarchar(max)=N'CREATE DATABASE '+QUOTENAME(@DatabaseName)+N' COLLATE SQL_Latin1_General_CP1_CI_AS;';
    EXEC sys.sp_executesql @CreateSql;
    DECLARE @SetupSql nvarchar(max)=N'USE '+QUOTENAME(@DatabaseName)+N';
SET XACT_ABORT ON; BEGIN TRY BEGIN TRANSACTION;
CREATE TABLE dbo.[ActivityLog] (
    [ActivityLogID] int IDENTITY(1,1) NOT NULL,
    [ActorUserID] int NULL,
    [Action] nvarchar(150) NOT NULL,
    [TargetType] nvarchar(80) NULL,
    [TargetID] int NULL,
    [Details] nvarchar(max) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_ActivityLog] PRIMARY KEY ([ActivityLogID])
);
CREATE TABLE dbo.[Address] (
    [AddressID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [AddressLabel] nvarchar(50) NULL,
    [City] nvarchar(80) NOT NULL,
    [Area] nvarchar(100) NOT NULL,
    [Street] nvarchar(150) NULL,
    [BuildingNumber] nvarchar(30) NULL,
    [AdditionalDetails] nvarchar(500) NULL,
    [IsDefault] bit NOT NULL DEFAULT ((0)),
    CONSTRAINT [PK_Address] PRIMARY KEY ([AddressID])
);
CREATE TABLE dbo.[AIConversation] (
    [ConversationID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    [LastMessageAt] datetime2(0) NULL,
    CONSTRAINT [PK_AIConversation] PRIMARY KEY ([ConversationID])
);
CREATE TABLE dbo.[AIMessage] (
    [MessageID] int IDENTITY(1,1) NOT NULL,
    [ConversationID] int NOT NULL,
    [SenderRole] nvarchar(20) NOT NULL,
    [MessageText] nvarchar(max) NOT NULL,
    [SentAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_AIMessage] PRIMARY KEY ([MessageID])
);
CREATE TABLE dbo.[AIUsage] (
    [AIUsageID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [FreeSendsUsed] int NOT NULL DEFAULT ((0)),
    [PaidAccessExpiresAt] datetime2(0) NULL,
    [UpdatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_AIUsage] PRIMARY KEY ([AIUsageID])
);
CREATE TABLE dbo.[Appointment] (
    [AppointmentID] int IDENTITY(1,1) NOT NULL,
    [PatientUserID] int NOT NULL,
    [DoctorID] int NOT NULL,
    [StartsAt] datetime2(0) NOT NULL,
    [EndsAt] datetime2(0) NOT NULL,
    [ConsultationFee] decimal(12,2) NOT NULL,
    [DepositAmount] decimal(12,2) NOT NULL DEFAULT ((0)),
    [PaymentDueAt] datetime2(0) NULL,
    [Status] nvarchar(25) NOT NULL DEFAULT (N''Pending''),
    [CancelledAt] datetime2(0) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_Appointment] PRIMARY KEY ([AppointmentID])
);
CREATE TABLE dbo.[CareAssignment] (
    [AssignmentID] int IDENTITY(1,1) NOT NULL,
    [CareRequestID] int NOT NULL,
    [NurseID] int NOT NULL,
    [Decision] nvarchar(20) NOT NULL DEFAULT (N''Pending''),
    [DecidedAt] datetime2(0) NULL,
    [DepositDueAt] datetime2(0) NULL,
    CONSTRAINT [PK_CareAssignment] PRIMARY KEY ([AssignmentID])
);
CREATE TABLE dbo.[CarePlusPasswordReset] (
    [TokenHash] char(64) NOT NULL,
    [UserID] int NOT NULL,
    [ExpiresAt] bigint NOT NULL,
    CONSTRAINT [PK_CarePlusPasswordReset] PRIMARY KEY ([TokenHash])
);
CREATE TABLE dbo.[CarePlusUserProfile] (
    [UserID] int NOT NULL,
    [Details] nvarchar(max) NOT NULL,
    CONSTRAINT [PK_CarePlusUserProfile] PRIMARY KEY ([UserID])
);
CREATE TABLE dbo.[CarePlusExternalLogin] (
    [Provider] nvarchar(32) NOT NULL,
    [Subject] nvarchar(255) COLLATE Latin1_General_100_BIN2 NOT NULL,
    [UserID] int NOT NULL,
    [CreatedAt] datetime2 NOT NULL,
    [EmailVerifiedAt] datetime2 NULL,
    CONSTRAINT [PK_CarePlusExternalLogin] PRIMARY KEY ([Provider], [Subject])
);
CREATE TABLE dbo.[CarePlusUserState] (
    [UserID] int NOT NULL,
    [StateKey] nvarchar(150) NOT NULL,
    [StateValue] nvarchar(max) NOT NULL,
    CONSTRAINT [PK_CarePlusUserState] PRIMARY KEY ([UserID], [StateKey])
);
CREATE TABLE dbo.[CarePlusWebSession] (
    [TokenHash] char(64) NOT NULL,
    [UserID] int NOT NULL,
    [ExpiresAt] bigint NOT NULL,
    CONSTRAINT [PK_CarePlusWebSession] PRIMARY KEY ([TokenHash])
);
CREATE TABLE dbo.[CareRequest] (
    [CareRequestID] int IDENTITY(1,1) NOT NULL,
    [PatientUserID] int NOT NULL,
    [CareServiceID] int NOT NULL,
    [PreferredNurseID] int NULL,
    [AddressID] int NULL,
    [VisitAddressSnapshot] nvarchar(700) NOT NULL,
    [ElderlyName] nvarchar(150) NOT NULL,
    [DetailsJson] nvarchar(max) NULL,
    [ElderlyAge] smallint NULL,
    [PreferredStartAt] datetime2(0) NOT NULL,
    [DurationHours] decimal(5,2) NOT NULL,
    [QuotedTotal] decimal(12,2) NOT NULL,
    [Status] nvarchar(25) NOT NULL DEFAULT (N''Pending''),
    [CancelledAt] datetime2(0) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_CareRequest] PRIMARY KEY ([CareRequestID])
);
CREATE TABLE dbo.[CareService] (
    [CareServiceID] int IDENTITY(1,1) NOT NULL,
    [ServiceName] nvarchar(150) NOT NULL,
    [Description] nvarchar(1000) NULL,
    [IsActive] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_CareService] PRIMARY KEY ([CareServiceID])
);
CREATE TABLE dbo.[CareVisit] (
    [VisitID] int IDENTITY(1,1) NOT NULL,
    [AssignmentID] int NOT NULL,
    [StartedAt] datetime2(0) NULL,
    [EndedAt] datetime2(0) NULL,
    [Status] nvarchar(20) NOT NULL DEFAULT (N''Not Started''),
    CONSTRAINT [PK_CareVisit] PRIMARY KEY ([VisitID])
);
CREATE TABLE dbo.[Cart] (
    [CartID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [UpdatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_Cart] PRIMARY KEY ([CartID])
);
CREATE TABLE dbo.[CartItem] (
    [CartItemID] int IDENTITY(1,1) NOT NULL,
    [CartID] int NOT NULL,
    [ProductID] int NOT NULL,
    [Quantity] int NOT NULL,
    CONSTRAINT [PK_CartItem] PRIMARY KEY ([CartItemID])
);
CREATE TABLE dbo.[Category] (
    [CategoryID] int IDENTITY(1,1) NOT NULL,
    [CategoryName] nvarchar(120) NOT NULL,
    CONSTRAINT [PK_Category] PRIMARY KEY ([CategoryID])
);
CREATE TABLE dbo.[Commission] (
    [CommissionID] int IDENTITY(1,1) NOT NULL,
    [PaymentID] int NOT NULL,
    [CommissionRuleID] int NULL,
    [RateApplied] decimal(5,2) NOT NULL,
    [CommissionAmount] decimal(12,2) NOT NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_Commission] PRIMARY KEY ([CommissionID])
);
CREATE TABLE dbo.[CommissionRule] (
    [CommissionRuleID] int IDENTITY(1,1) NOT NULL,
    [ServiceType] nvarchar(40) NOT NULL,
    [ProviderUserID] int NULL,
    [RatePercent] decimal(5,2) NOT NULL,
    [EffectiveFrom] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    [IsActive] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_CommissionRule] PRIMARY KEY ([CommissionRuleID])
);
CREATE TABLE dbo.[DoctorProfile] (
    [DoctorID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [SpecialtyID] int NOT NULL,
    [ClinicName] nvarchar(160) NOT NULL,
    [ClinicAddress] nvarchar(500) NOT NULL,
    [ConsultationFee] decimal(12,2) NOT NULL,
    [IsAvailable] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_DoctorProfile] PRIMARY KEY ([DoctorID])
);
CREATE TABLE dbo.[DoctorSchedule] (
    [ScheduleID] int IDENTITY(1,1) NOT NULL,
    [DoctorID] int NOT NULL,
    [DayOfWeek] tinyint NOT NULL,
    [StartTime] time(0) NOT NULL,
    [EndTime] time(0) NOT NULL,
    [BreakStart] time(0) NULL,
    [BreakEnd] time(0) NULL,
    CONSTRAINT [PK_DoctorSchedule] PRIMARY KEY ([ScheduleID])
);
CREATE TABLE dbo.[DoctorTimeOff] (
    [TimeOffID] int IDENTITY(1,1) NOT NULL,
    [DoctorID] int NOT NULL,
    [StartAt] datetime2(0) NOT NULL,
    [EndAt] datetime2(0) NOT NULL,
    [Reason] nvarchar(300) NULL,
    CONSTRAINT [PK_DoctorTimeOff] PRIMARY KEY ([TimeOffID])
);
CREATE TABLE dbo.[Document] (
    [DocumentID] int IDENTITY(1,1) NOT NULL,
    [ApplicationID] int NOT NULL,
    [DocumentType] nvarchar(80) NOT NULL,
    [FileUrl] nvarchar(1000) NOT NULL,
    [VerificationStatus] nvarchar(25) NOT NULL DEFAULT (N''Pending''),
    [UploadedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_Document] PRIMARY KEY ([DocumentID])
);
CREATE TABLE dbo.[InventoryBatch] (
    [BatchID] int IDENTITY(1,1) NOT NULL,
    [PharmacyMedicineID] int NOT NULL,
    [BatchNumber] nvarchar(100) NOT NULL,
    [ExpiresAt] date NOT NULL,
    [QuantityAvailable] int NOT NULL DEFAULT ((0)),
    CONSTRAINT [PK_InventoryBatch] PRIMARY KEY ([BatchID])
);
CREATE TABLE dbo.[Medicine] (
    [MedicineID] int IDENTITY(1,1) NOT NULL,
    [MedicineName] nvarchar(200) NOT NULL,
    [Strength] nvarchar(80) NULL,
    [DosageForm] nvarchar(80) NULL,
    [IsActive] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_Medicine] PRIMARY KEY ([MedicineID])
);
CREATE TABLE dbo.[Notification] (
    [NotificationID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [Title] nvarchar(200) NOT NULL,
    [Message] nvarchar(1500) NOT NULL,
    [IsRead] bit NOT NULL DEFAULT ((0)),
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_Notification] PRIMARY KEY ([NotificationID])
);
CREATE TABLE dbo.[NurseProfile] (
    [NurseID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [ServiceArea] nvarchar(200) NULL,
    [HourlyRate] decimal(12,2) NOT NULL,
    [IsAvailable] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_NurseProfile] PRIMARY KEY ([NurseID])
);
CREATE TABLE dbo.[NurseSchedule] (
    [NurseScheduleID] int IDENTITY(1,1) NOT NULL,
    [NurseID] int NOT NULL,
    [DayOfWeek] tinyint NOT NULL,
    [StartTime] time(0) NOT NULL,
    [EndTime] time(0) NOT NULL,
    CONSTRAINT [PK_NurseSchedule] PRIMARY KEY ([NurseScheduleID])
);
CREATE TABLE dbo.[Payment] (
    [PaymentID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [AppointmentID] int NULL,
    [CareRequestID] int NULL,
    [PharmacyOrderID] int NULL,
    [StoreOrderID] int NULL,
    [AIUsageID] int NULL,
    [Amount] decimal(12,2) NOT NULL,
    [PaymentMethod] nvarchar(40) NULL,
    [Status] nvarchar(20) NOT NULL DEFAULT (N''Pending''),
    [ProviderReference] nvarchar(160) NULL,
    [GatewayMessageId] nvarchar(160) NULL,
    [GatewayInstructionId] nvarchar(160) NULL,
    [GatewayEndToEnd] nvarchar(160) NULL,
    [GatewayStatus] nvarchar(80) NULL,
    [PaidAt] datetime2(0) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_Payment] PRIMARY KEY ([PaymentID])
);
CREATE TABLE dbo.[Pharmacy] (
    [PharmacyID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [PharmacyName] nvarchar(200) NOT NULL,
    [AddressText] nvarchar(500) NOT NULL,
    [IsOpen] bit NOT NULL DEFAULT ((0)),
    [IsActive] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_Pharmacy] PRIMARY KEY ([PharmacyID])
);
CREATE TABLE dbo.[PharmacyMedicine] (
    [PharmacyMedicineID] int IDENTITY(1,1) NOT NULL,
    [PharmacyID] int NOT NULL,
    [MedicineID] int NOT NULL,
    [UnitPrice] decimal(12,2) NOT NULL,
    [IsListed] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_PharmacyMedicine] PRIMARY KEY ([PharmacyMedicineID])
);
CREATE TABLE dbo.[PharmacyOrder] (
    [PharmacyOrderID] int IDENTITY(1,1) NOT NULL,
    [PatientUserID] int NOT NULL,
    [PharmacyID] int NOT NULL,
    [AddressID] int NULL,
    [DeliveryAddressSnapshot] nvarchar(700) NOT NULL,
    [TotalAmount] decimal(12,2) NOT NULL,
    [Status] nvarchar(25) NOT NULL DEFAULT (N''Pending''),
    [DeliveryStatus] nvarchar(25) NOT NULL DEFAULT (N''Not Started''),
    [DeliveredAt] datetime2(0) NULL,
    [CancelledAt] datetime2(0) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_PharmacyOrder] PRIMARY KEY ([PharmacyOrderID])
);
CREATE TABLE dbo.[PharmacyOrderItem] (
    [PharmacyOrderItemID] int IDENTITY(1,1) NOT NULL,
    [PharmacyOrderID] int NOT NULL,
    [PharmacyMedicineID] int NOT NULL,
    [BatchID] int NULL,
    [Quantity] int NOT NULL,
    [UnitPriceAtOrder] decimal(12,2) NOT NULL,
    CONSTRAINT [PK_PharmacyOrderItem] PRIMARY KEY ([PharmacyOrderItemID])
);
CREATE TABLE dbo.[Product] (
    [ProductID] int IDENTITY(1,1) NOT NULL,
    [CategoryID] int NOT NULL,
    [ProductName] nvarchar(200) NOT NULL,
    [Description] nvarchar(max) NULL,
    [UnitPrice] decimal(12,2) NOT NULL,
    [StockQuantity] int NOT NULL DEFAULT ((0)),
    [IsActive] bit NOT NULL DEFAULT ((1)),
    CONSTRAINT [PK_Product] PRIMARY KEY ([ProductID])
);
CREATE TABLE dbo.[ProductImage] (
    [ProductImageID] int IDENTITY(1,1) NOT NULL,
    [ProductID] int NOT NULL,
    [ImageUrl] nvarchar(1000) NOT NULL,
    [IsPrimary] bit NOT NULL DEFAULT ((0)),
    [SortOrder] int NOT NULL DEFAULT ((0)),
    CONSTRAINT [PK_ProductImage] PRIMARY KEY ([ProductImageID])
);
CREATE TABLE dbo.[ProfessionalApplication] (
    [ApplicationID] int IDENTITY(1,1) NOT NULL,
    [UserID] int NOT NULL,
    [RequestedRoleID] int NOT NULL,
    [Status] nvarchar(35) NOT NULL DEFAULT (N''Draft''),
    [UniversityName] nvarchar(200) NULL,
    [GraduationYear] smallint NULL,
    [LicenseNumber] nvarchar(100) NULL,
    [LicenseExpiresAt] date NULL,
    [ReviewReason] nvarchar(1000) NULL,
    [ReviewedByUserID] int NULL,
    [ReviewedAt] datetime2(0) NULL,
    [SubmittedAt] datetime2(0) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_ProfessionalApplication] PRIMARY KEY ([ApplicationID])
);
CREATE TABLE dbo.[Role] (
    [RoleID] int IDENTITY(1,1) NOT NULL,
    [RoleName] nvarchar(40) NOT NULL,
    CONSTRAINT [PK_Role] PRIMARY KEY ([RoleID])
);
CREATE TABLE dbo.[Specialty] (
    [SpecialtyID] int IDENTITY(1,1) NOT NULL,
    [SpecialtyName] nvarchar(120) NOT NULL,
    CONSTRAINT [PK_Specialty] PRIMARY KEY ([SpecialtyID])
);
CREATE TABLE dbo.[StoreOrder] (
    [StoreOrderID] int IDENTITY(1,1) NOT NULL,
    [PatientUserID] int NOT NULL,
    [AddressID] int NULL,
    [DeliveryAddressSnapshot] nvarchar(700) NOT NULL,
    [TotalAmount] decimal(12,2) NOT NULL,
    [Status] nvarchar(25) NOT NULL DEFAULT (N''Pending''),
    [DeliveryStatus] nvarchar(25) NOT NULL DEFAULT (N''Not Started''),
    [DeliveredAt] datetime2(0) NULL,
    [CancelledAt] datetime2(0) NULL,
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_StoreOrder] PRIMARY KEY ([StoreOrderID])
);
CREATE TABLE dbo.[StoreOrderItem] (
    [StoreOrderItemID] int IDENTITY(1,1) NOT NULL,
    [StoreOrderID] int NOT NULL,
    [CartItemID] int NOT NULL,
    [ProductID] int NOT NULL,
    [Quantity] int NOT NULL,
    [UnitPriceAtOrder] decimal(12,2) NOT NULL,
    CONSTRAINT [PK_StoreOrderItem] PRIMARY KEY ([StoreOrderItemID])
);
CREATE TABLE dbo.[User] (
    [UserID] int IDENTITY(1,1) NOT NULL,
    [RoleID] int NOT NULL,
    [FullName] nvarchar(150) NOT NULL,
    [Email] nvarchar(254) NOT NULL,
    [PasswordHash] nvarchar(500) NOT NULL,
    [Phone] nvarchar(30) NULL,
    [IsActive] bit NOT NULL DEFAULT ((1)),
    [CreatedAt] datetime2(0) NOT NULL DEFAULT (sysutcdatetime()),
    CONSTRAINT [PK_User] PRIMARY KEY ([UserID])
);
ALTER TABLE dbo.[ActivityLog] ADD CONSTRAINT [FK_ActivityLog_ActorUserID] FOREIGN KEY ([ActorUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_ActivityLog_ActorUserID] ON dbo.[ActivityLog] ([ActorUserID]);
ALTER TABLE dbo.[Address] ADD CONSTRAINT [FK_Address_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_Address_UserID] ON dbo.[Address] ([UserID]);
ALTER TABLE dbo.[AIConversation] ADD CONSTRAINT [FK_AIConversation_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_AIConversation_UserID] ON dbo.[AIConversation] ([UserID]);
ALTER TABLE dbo.[AIMessage] ADD CONSTRAINT [FK_AIMessage_ConversationID] FOREIGN KEY ([ConversationID]) REFERENCES dbo.[AIConversation] ([ConversationID]);
CREATE INDEX [IX_AIMessage_ConversationID] ON dbo.[AIMessage] ([ConversationID]);
ALTER TABLE dbo.[AIUsage] ADD CONSTRAINT [FK_AIUsage_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_AIUsage_UserID] ON dbo.[AIUsage] ([UserID]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT [FK_Appointment_PatientUserID] FOREIGN KEY ([PatientUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_Appointment_PatientUserID] ON dbo.[Appointment] ([PatientUserID]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT [FK_Appointment_DoctorID] FOREIGN KEY ([DoctorID]) REFERENCES dbo.[DoctorProfile] ([DoctorID]);
CREATE INDEX [IX_Appointment_DoctorID] ON dbo.[Appointment] ([DoctorID]);
ALTER TABLE dbo.[CareAssignment] ADD CONSTRAINT [FK_CareAssignment_CareRequestID] FOREIGN KEY ([CareRequestID]) REFERENCES dbo.[CareRequest] ([CareRequestID]);
CREATE INDEX [IX_CareAssignment_CareRequestID] ON dbo.[CareAssignment] ([CareRequestID]);
ALTER TABLE dbo.[CareAssignment] ADD CONSTRAINT [FK_CareAssignment_NurseID] FOREIGN KEY ([NurseID]) REFERENCES dbo.[NurseProfile] ([NurseID]);
CREATE INDEX [IX_CareAssignment_NurseID] ON dbo.[CareAssignment] ([NurseID]);
ALTER TABLE dbo.[CarePlusPasswordReset] ADD CONSTRAINT [FK_CarePlusPasswordReset_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_CarePlusPasswordReset_UserID] ON dbo.[CarePlusPasswordReset] ([UserID]);
ALTER TABLE dbo.[CarePlusUserProfile] ADD CONSTRAINT [FK_CarePlusUserProfile_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
ALTER TABLE dbo.[CarePlusExternalLogin] ADD CONSTRAINT [FK_CarePlusExternalLogin_User] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE UNIQUE INDEX [IX_CarePlusExternalLogin_UserID_Provider] ON dbo.[CarePlusExternalLogin] ([UserID], [Provider]);
CREATE INDEX [IX_CarePlusUserProfile_UserID] ON dbo.[CarePlusUserProfile] ([UserID]);
ALTER TABLE dbo.[CarePlusUserState] ADD CONSTRAINT [FK_CarePlusUserState_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_CarePlusUserState_UserID] ON dbo.[CarePlusUserState] ([UserID]);
ALTER TABLE dbo.[CarePlusWebSession] ADD CONSTRAINT [FK_CarePlusWebSession_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_CarePlusWebSession_UserID] ON dbo.[CarePlusWebSession] ([UserID]);
ALTER TABLE dbo.[CareRequest] ADD CONSTRAINT [FK_CareRequest_PatientUserID] FOREIGN KEY ([PatientUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_CareRequest_PatientUserID] ON dbo.[CareRequest] ([PatientUserID]);
ALTER TABLE dbo.[CareRequest] ADD CONSTRAINT [FK_CareRequest_PreferredNurseID] FOREIGN KEY ([PreferredNurseID]) REFERENCES dbo.[NurseProfile] ([NurseID]);
CREATE INDEX [IX_CareRequest_PreferredNurseID] ON dbo.[CareRequest] ([PreferredNurseID]);
ALTER TABLE dbo.[CareRequest] ADD CONSTRAINT [FK_CareRequest_AddressID] FOREIGN KEY ([AddressID]) REFERENCES dbo.[Address] ([AddressID]);
CREATE INDEX [IX_CareRequest_AddressID] ON dbo.[CareRequest] ([AddressID]);
ALTER TABLE dbo.[CareVisit] ADD CONSTRAINT [FK_CareVisit_AssignmentID] FOREIGN KEY ([AssignmentID]) REFERENCES dbo.[CareAssignment] ([AssignmentID]);
CREATE INDEX [IX_CareVisit_AssignmentID] ON dbo.[CareVisit] ([AssignmentID]);
ALTER TABLE dbo.[Cart] ADD CONSTRAINT [FK_Cart_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_Cart_UserID] ON dbo.[Cart] ([UserID]);
ALTER TABLE dbo.[CartItem] ADD CONSTRAINT [FK_CartItem_CartID] FOREIGN KEY ([CartID]) REFERENCES dbo.[Cart] ([CartID]);
CREATE INDEX [IX_CartItem_CartID] ON dbo.[CartItem] ([CartID]);
ALTER TABLE dbo.[CartItem] ADD CONSTRAINT [FK_CartItem_ProductID] FOREIGN KEY ([ProductID]) REFERENCES dbo.[Product] ([ProductID]);
CREATE INDEX [IX_CartItem_ProductID] ON dbo.[CartItem] ([ProductID]);
ALTER TABLE dbo.[Commission] ADD CONSTRAINT [FK_Commission_PaymentID] FOREIGN KEY ([PaymentID]) REFERENCES dbo.[Payment] ([PaymentID]);
CREATE INDEX [IX_Commission_PaymentID] ON dbo.[Commission] ([PaymentID]);
ALTER TABLE dbo.[Commission] ADD CONSTRAINT [FK_Commission_CommissionRuleID] FOREIGN KEY ([CommissionRuleID]) REFERENCES dbo.[CommissionRule] ([CommissionRuleID]);
CREATE INDEX [IX_Commission_CommissionRuleID] ON dbo.[Commission] ([CommissionRuleID]);
ALTER TABLE dbo.[CommissionRule] ADD CONSTRAINT [FK_CommissionRule_ProviderUserID] FOREIGN KEY ([ProviderUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_CommissionRule_ProviderUserID] ON dbo.[CommissionRule] ([ProviderUserID]);
ALTER TABLE dbo.[DoctorProfile] ADD CONSTRAINT [FK_DoctorProfile_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_DoctorProfile_UserID] ON dbo.[DoctorProfile] ([UserID]);
ALTER TABLE dbo.[DoctorProfile] ADD CONSTRAINT [FK_DoctorProfile_SpecialtyID] FOREIGN KEY ([SpecialtyID]) REFERENCES dbo.[Specialty] ([SpecialtyID]);
CREATE INDEX [IX_DoctorProfile_SpecialtyID] ON dbo.[DoctorProfile] ([SpecialtyID]);
ALTER TABLE dbo.[DoctorSchedule] ADD CONSTRAINT [FK_DoctorSchedule_DoctorID] FOREIGN KEY ([DoctorID]) REFERENCES dbo.[DoctorProfile] ([DoctorID]);
CREATE INDEX [IX_DoctorSchedule_DoctorID] ON dbo.[DoctorSchedule] ([DoctorID]);
ALTER TABLE dbo.[DoctorTimeOff] ADD CONSTRAINT [FK_DoctorTimeOff_DoctorID] FOREIGN KEY ([DoctorID]) REFERENCES dbo.[DoctorProfile] ([DoctorID]);
CREATE INDEX [IX_DoctorTimeOff_DoctorID] ON dbo.[DoctorTimeOff] ([DoctorID]);
ALTER TABLE dbo.[Document] ADD CONSTRAINT [FK_Document_ApplicationID] FOREIGN KEY ([ApplicationID]) REFERENCES dbo.[ProfessionalApplication] ([ApplicationID]);
CREATE INDEX [IX_Document_ApplicationID] ON dbo.[Document] ([ApplicationID]);
ALTER TABLE dbo.[InventoryBatch] ADD CONSTRAINT [FK_InventoryBatch_PharmacyMedicineID] FOREIGN KEY ([PharmacyMedicineID]) REFERENCES dbo.[PharmacyMedicine] ([PharmacyMedicineID]);
CREATE INDEX [IX_InventoryBatch_PharmacyMedicineID] ON dbo.[InventoryBatch] ([PharmacyMedicineID]);
ALTER TABLE dbo.[Notification] ADD CONSTRAINT [FK_Notification_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_Notification_UserID] ON dbo.[Notification] ([UserID]);
ALTER TABLE dbo.[NurseProfile] ADD CONSTRAINT [FK_NurseProfile_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_NurseProfile_UserID] ON dbo.[NurseProfile] ([UserID]);
ALTER TABLE dbo.[NurseSchedule] ADD CONSTRAINT [FK_NurseSchedule_NurseID] FOREIGN KEY ([NurseID]) REFERENCES dbo.[NurseProfile] ([NurseID]);
CREATE INDEX [IX_NurseSchedule_NurseID] ON dbo.[NurseSchedule] ([NurseID]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [FK_Payment_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_Payment_UserID] ON dbo.[Payment] ([UserID]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [FK_Payment_AppointmentID] FOREIGN KEY ([AppointmentID]) REFERENCES dbo.[Appointment] ([AppointmentID]);
CREATE INDEX [IX_Payment_AppointmentID] ON dbo.[Payment] ([AppointmentID]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [FK_Payment_CareRequestID] FOREIGN KEY ([CareRequestID]) REFERENCES dbo.[CareRequest] ([CareRequestID]);
CREATE INDEX [IX_Payment_CareRequestID] ON dbo.[Payment] ([CareRequestID]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [FK_Payment_PharmacyOrderID] FOREIGN KEY ([PharmacyOrderID]) REFERENCES dbo.[PharmacyOrder] ([PharmacyOrderID]);
CREATE INDEX [IX_Payment_PharmacyOrderID] ON dbo.[Payment] ([PharmacyOrderID]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [FK_Payment_StoreOrderID] FOREIGN KEY ([StoreOrderID]) REFERENCES dbo.[StoreOrder] ([StoreOrderID]);
CREATE INDEX [IX_Payment_StoreOrderID] ON dbo.[Payment] ([StoreOrderID]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [FK_Payment_AIUsageID] FOREIGN KEY ([AIUsageID]) REFERENCES dbo.[AIUsage] ([AIUsageID]);
CREATE INDEX [IX_Payment_AIUsageID] ON dbo.[Payment] ([AIUsageID]);
ALTER TABLE dbo.[Pharmacy] ADD CONSTRAINT [FK_Pharmacy_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_Pharmacy_UserID] ON dbo.[Pharmacy] ([UserID]);
ALTER TABLE dbo.[PharmacyMedicine] ADD CONSTRAINT [FK_PharmacyMedicine_PharmacyID] FOREIGN KEY ([PharmacyID]) REFERENCES dbo.[Pharmacy] ([PharmacyID]);
CREATE INDEX [IX_PharmacyMedicine_PharmacyID] ON dbo.[PharmacyMedicine] ([PharmacyID]);
ALTER TABLE dbo.[PharmacyMedicine] ADD CONSTRAINT [FK_PharmacyMedicine_MedicineID] FOREIGN KEY ([MedicineID]) REFERENCES dbo.[Medicine] ([MedicineID]);
CREATE INDEX [IX_PharmacyMedicine_MedicineID] ON dbo.[PharmacyMedicine] ([MedicineID]);
ALTER TABLE dbo.[PharmacyOrder] ADD CONSTRAINT [FK_PharmacyOrder_PatientUserID] FOREIGN KEY ([PatientUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_PharmacyOrder_PatientUserID] ON dbo.[PharmacyOrder] ([PatientUserID]);
ALTER TABLE dbo.[PharmacyOrder] ADD CONSTRAINT [FK_PharmacyOrder_PharmacyID] FOREIGN KEY ([PharmacyID]) REFERENCES dbo.[Pharmacy] ([PharmacyID]);
CREATE INDEX [IX_PharmacyOrder_PharmacyID] ON dbo.[PharmacyOrder] ([PharmacyID]);
ALTER TABLE dbo.[PharmacyOrder] ADD CONSTRAINT [FK_PharmacyOrder_AddressID] FOREIGN KEY ([AddressID]) REFERENCES dbo.[Address] ([AddressID]);
CREATE INDEX [IX_PharmacyOrder_AddressID] ON dbo.[PharmacyOrder] ([AddressID]);
ALTER TABLE dbo.[PharmacyOrderItem] ADD CONSTRAINT [FK_PharmacyOrderItem_PharmacyOrderID] FOREIGN KEY ([PharmacyOrderID]) REFERENCES dbo.[PharmacyOrder] ([PharmacyOrderID]);
CREATE INDEX [IX_PharmacyOrderItem_PharmacyOrderID] ON dbo.[PharmacyOrderItem] ([PharmacyOrderID]);
ALTER TABLE dbo.[PharmacyOrderItem] ADD CONSTRAINT [FK_PharmacyOrderItem_PharmacyMedicineID] FOREIGN KEY ([PharmacyMedicineID]) REFERENCES dbo.[PharmacyMedicine] ([PharmacyMedicineID]);
CREATE INDEX [IX_PharmacyOrderItem_PharmacyMedicineID] ON dbo.[PharmacyOrderItem] ([PharmacyMedicineID]);
ALTER TABLE dbo.[PharmacyOrderItem] ADD CONSTRAINT [FK_PharmacyOrderItem_BatchID] FOREIGN KEY ([BatchID]) REFERENCES dbo.[InventoryBatch] ([BatchID]);
CREATE INDEX [IX_PharmacyOrderItem_BatchID] ON dbo.[PharmacyOrderItem] ([BatchID]);
ALTER TABLE dbo.[Product] ADD CONSTRAINT [FK_Product_CategoryID] FOREIGN KEY ([CategoryID]) REFERENCES dbo.[Category] ([CategoryID]);
CREATE INDEX [IX_Product_CategoryID] ON dbo.[Product] ([CategoryID]);
ALTER TABLE dbo.[ProductImage] ADD CONSTRAINT [FK_ProductImage_ProductID] FOREIGN KEY ([ProductID]) REFERENCES dbo.[Product] ([ProductID]);
CREATE INDEX [IX_ProductImage_ProductID] ON dbo.[ProductImage] ([ProductID]);
ALTER TABLE dbo.[ProfessionalApplication] ADD CONSTRAINT [FK_ProfessionalApplication_UserID] FOREIGN KEY ([UserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_ProfessionalApplication_UserID] ON dbo.[ProfessionalApplication] ([UserID]);
ALTER TABLE dbo.[ProfessionalApplication] ADD CONSTRAINT [FK_ProfessionalApplication_RequestedRoleID] FOREIGN KEY ([RequestedRoleID]) REFERENCES dbo.[Role] ([RoleID]);
CREATE INDEX [IX_ProfessionalApplication_RequestedRoleID] ON dbo.[ProfessionalApplication] ([RequestedRoleID]);
ALTER TABLE dbo.[ProfessionalApplication] ADD CONSTRAINT [FK_ProfessionalApplication_ReviewedByUserID] FOREIGN KEY ([ReviewedByUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_ProfessionalApplication_ReviewedByUserID] ON dbo.[ProfessionalApplication] ([ReviewedByUserID]);
ALTER TABLE dbo.[StoreOrder] ADD CONSTRAINT [FK_StoreOrder_PatientUserID] FOREIGN KEY ([PatientUserID]) REFERENCES dbo.[User] ([UserID]);
CREATE INDEX [IX_StoreOrder_PatientUserID] ON dbo.[StoreOrder] ([PatientUserID]);
ALTER TABLE dbo.[StoreOrder] ADD CONSTRAINT [FK_StoreOrder_AddressID] FOREIGN KEY ([AddressID]) REFERENCES dbo.[Address] ([AddressID]);
CREATE INDEX [IX_StoreOrder_AddressID] ON dbo.[StoreOrder] ([AddressID]);
ALTER TABLE dbo.[StoreOrderItem] ADD CONSTRAINT [FK_StoreOrderItem_StoreOrderID] FOREIGN KEY ([StoreOrderID]) REFERENCES dbo.[StoreOrder] ([StoreOrderID]);
CREATE INDEX [IX_StoreOrderItem_StoreOrderID] ON dbo.[StoreOrderItem] ([StoreOrderID]);
ALTER TABLE dbo.[StoreOrderItem] ADD CONSTRAINT [FK_StoreOrderItem_CartItemID] FOREIGN KEY ([CartItemID]) REFERENCES dbo.[CartItem] ([CartItemID]);
CREATE INDEX [IX_StoreOrderItem_CartItemID] ON dbo.[StoreOrderItem] ([CartItemID]);
ALTER TABLE dbo.[StoreOrderItem] ADD CONSTRAINT [FK_StoreOrderItem_ProductID] FOREIGN KEY ([ProductID]) REFERENCES dbo.[Product] ([ProductID]);
CREATE INDEX [IX_StoreOrderItem_ProductID] ON dbo.[StoreOrderItem] ([ProductID]);
ALTER TABLE dbo.[User] ADD CONSTRAINT [FK_User_RoleID] FOREIGN KEY ([RoleID]) REFERENCES dbo.[Role] ([RoleID]);
CREATE INDEX [IX_User_RoleID] ON dbo.[User] ([RoleID]);
ALTER TABLE dbo.[DoctorTimeOff] ADD CONSTRAINT [CK_DoctorTimeOff_Range] CHECK ([StartAt]<[EndAt]);
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [CK_Payment_Amount] CHECK ([Amount]>=(0));
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [CK_Payment_Status] CHECK ([Status]=N''Cancelled'' OR [Status]=N''Failed'' OR [Status]=N''Succeeded'' OR [Status]=N''Pending'');
ALTER TABLE dbo.[Payment] ADD CONSTRAINT [CK_Payment_OneTarget] CHECK (((((case when [AppointmentID] IS NOT NULL then (1) else (0) end+case when [CareRequestID] IS NOT NULL then (1) else (0) end)+case when [PharmacyOrderID] IS NOT NULL then (1) else (0) end)+case when [StoreOrderID] IS NOT NULL then (1) else (0) end)+case when [AIUsageID] IS NOT NULL then (1) else (0) end)=(1));
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT [CK_Appointment_Time] CHECK ([StartsAt]<[EndsAt]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT [CK_Appointment_Fees] CHECK ([ConsultationFee]>=(0) AND [DepositAmount]>=(0) AND [DepositAmount]<=[ConsultationFee]);
ALTER TABLE dbo.[Appointment] ADD CONSTRAINT [CK_Appointment_Status] CHECK ([Status]=N''Completed'' OR [Status]=N''Expired'' OR [Status]=N''Cancelled'' OR [Status]=N''Rejected'' OR [Status]=N''Confirmed'' OR [Status]=N''Awaiting Payment'' OR [Status]=N''Accepted'' OR [Status]=N''Pending'');
ALTER TABLE dbo.[CommissionRule] ADD CONSTRAINT [CK_CommissionRule_Rate] CHECK ([RatePercent]>=(0) AND [RatePercent]<=(100));
ALTER TABLE dbo.[NurseSchedule] ADD CONSTRAINT [CK_NurseSchedule_Day] CHECK ([DayOfWeek]>=(1) AND [DayOfWeek]<=(7));
ALTER TABLE dbo.[NurseSchedule] ADD CONSTRAINT [CK_NurseSchedule_Time] CHECK ([StartTime]<[EndTime]);
ALTER TABLE dbo.[Commission] ADD CONSTRAINT [CK_Commission_Rate] CHECK ([RateApplied]>=(0) AND [RateApplied]<=(100) AND [CommissionAmount]>=(0));
ALTER TABLE dbo.[AIMessage] ADD CONSTRAINT [CK_AIMessage_Sender] CHECK ([SenderRole]=N''System'' OR [SenderRole]=N''Assistant'' OR [SenderRole]=N''User'');
ALTER TABLE dbo.[CareRequest] ADD CONSTRAINT [CK_CareRequest_Age] CHECK ([ElderlyAge] IS NULL OR [ElderlyAge]>=(0) AND [ElderlyAge]<=(130));
ALTER TABLE dbo.[CareRequest] ADD CONSTRAINT [CK_CareRequest_MoneyTime] CHECK ([DurationHours]>(0) AND [QuotedTotal]>=(0));
ALTER TABLE dbo.[CareRequest] ADD CONSTRAINT [CK_CareRequest_Status] CHECK ([Status]=N''Completed'' OR [Status]=N''In Progress'' OR [Status]=N''Expired'' OR [Status]=N''Cancelled'' OR [Status]=N''Rejected'' OR [Status]=N''Confirmed'' OR [Status]=N''Awaiting Payment'' OR [Status]=N''Accepted'' OR [Status]=N''Pending'');
ALTER TABLE dbo.[CareAssignment] ADD CONSTRAINT [CK_CareAssignment_Decision] CHECK ([Decision]=N''Cancelled'' OR [Decision]=N''Rejected'' OR [Decision]=N''Accepted'' OR [Decision]=N''Pending'');
ALTER TABLE dbo.[CareVisit] ADD CONSTRAINT [CK_CareVisit_Times] CHECK ([EndedAt] IS NULL OR [StartedAt] IS NOT NULL AND [EndedAt]>=[StartedAt]);
ALTER TABLE dbo.[CareVisit] ADD CONSTRAINT [CK_CareVisit_Status] CHECK ([Status]=N''Cancelled'' OR [Status]=N''Completed'' OR [Status]=N''In Progress'' OR [Status]=N''Not Started'');
ALTER TABLE dbo.[PharmacyMedicine] ADD CONSTRAINT [CK_PharmacyMedicine_Price] CHECK ([UnitPrice]>=(0));
ALTER TABLE dbo.[InventoryBatch] ADD CONSTRAINT [CK_InventoryBatch_Quantity] CHECK ([QuantityAvailable]>=(0));
ALTER TABLE dbo.[Product] ADD CONSTRAINT [CK_Product_UnitPrice] CHECK ([UnitPrice]>=(0));
ALTER TABLE dbo.[Product] ADD CONSTRAINT [CK_Product_Stock] CHECK ([StockQuantity]>=(0));
ALTER TABLE dbo.[ProductImage] ADD CONSTRAINT [CK_ProductImage_SortOrder] CHECK ([SortOrder]>=(0));
ALTER TABLE dbo.[CartItem] ADD CONSTRAINT [CK_CartItem_Quantity] CHECK ([Quantity]>(0));
ALTER TABLE dbo.[PharmacyOrder] ADD CONSTRAINT [CK_PharmacyOrder_Total] CHECK ([TotalAmount]>=(0));
ALTER TABLE dbo.[PharmacyOrder] ADD CONSTRAINT [CK_PharmacyOrder_Status] CHECK ([Status]=N''Completed'' OR [Status]=N''Out for Delivery'' OR [Status]=N''Preparing'' OR [Status]=N''Cancelled'' OR [Status]=N''Rejected'' OR [Status]=N''Accepted'' OR [Status]=N''Pending'');
ALTER TABLE dbo.[ProfessionalApplication] ADD CONSTRAINT [CK_ProfessionalApplication_Status] CHECK ([Status]=N''Rejected'' OR [Status]=N''Approved'' OR [Status]=N''Additional Documents Required'' OR [Status]=N''Pending Verification'' OR [Status]=N''Draft'');
ALTER TABLE dbo.[PharmacyOrder] ADD CONSTRAINT [CK_PharmacyOrder_Delivery] CHECK ([DeliveryStatus]=N''Cancelled'' OR [DeliveryStatus]=N''Delivered'' OR [DeliveryStatus]=N''Out for Delivery'' OR [DeliveryStatus]=N''Preparing'' OR [DeliveryStatus]=N''Not Started'');
ALTER TABLE dbo.[ProfessionalApplication] ADD CONSTRAINT [CK_ProfessionalApplication_GraduationYear] CHECK ([GraduationYear] IS NULL OR [GraduationYear]>=(1900) AND [GraduationYear]<=(2200));
ALTER TABLE dbo.[PharmacyOrderItem] ADD CONSTRAINT [CK_PharmacyOrderItem_QtyPrice] CHECK ([Quantity]>(0) AND [UnitPriceAtOrder]>=(0));
ALTER TABLE dbo.[Document] ADD CONSTRAINT [CK_Document_VerificationStatus] CHECK ([VerificationStatus]=N''Rejected'' OR [VerificationStatus]=N''Approved'' OR [VerificationStatus]=N''Pending'');
ALTER TABLE dbo.[DoctorProfile] ADD CONSTRAINT [CK_DoctorProfile_ConsultationFee] CHECK ([ConsultationFee]>=(0));
ALTER TABLE dbo.[StoreOrder] ADD CONSTRAINT [CK_StoreOrder_Total] CHECK ([TotalAmount]>=(0));
ALTER TABLE dbo.[StoreOrder] ADD CONSTRAINT [CK_StoreOrder_Status] CHECK ([Status]=N''Completed'' OR [Status]=N''Out for Delivery'' OR [Status]=N''Preparing'' OR [Status]=N''Cancelled'' OR [Status]=N''Confirmed'' OR [Status]=N''Pending'');
ALTER TABLE dbo.[StoreOrder] ADD CONSTRAINT [CK_StoreOrder_Delivery] CHECK ([DeliveryStatus]=N''Cancelled'' OR [DeliveryStatus]=N''Delivered'' OR [DeliveryStatus]=N''Out for Delivery'' OR [DeliveryStatus]=N''Preparing'' OR [DeliveryStatus]=N''Not Started'');
ALTER TABLE dbo.[NurseProfile] ADD CONSTRAINT [CK_NurseProfile_HourlyRate] CHECK ([HourlyRate]>=(0));
ALTER TABLE dbo.[StoreOrderItem] ADD CONSTRAINT [CK_StoreOrderItem_QtyPrice] CHECK ([Quantity]>(0) AND [UnitPriceAtOrder]>=(0));
ALTER TABLE dbo.[AIUsage] ADD CONSTRAINT [CK_AIUsage_FreeSends] CHECK ([FreeSendsUsed]>=(0));
ALTER TABLE dbo.[DoctorSchedule] ADD CONSTRAINT [CK_DoctorSchedule_Day] CHECK ([DayOfWeek]>=(1) AND [DayOfWeek]<=(7));
ALTER TABLE dbo.[DoctorSchedule] ADD CONSTRAINT [CK_DoctorSchedule_Hours] CHECK ([StartTime]<[EndTime]);
ALTER TABLE dbo.[DoctorSchedule] ADD CONSTRAINT [CK_DoctorSchedule_Break] CHECK ([BreakStart] IS NULL AND [BreakEnd] IS NULL OR [BreakStart] IS NOT NULL AND [BreakEnd] IS NOT NULL AND [StartTime]<=[BreakStart] AND [BreakStart]<[BreakEnd] AND [BreakEnd]<=[EndTime]);
CREATE UNIQUE INDEX [UQ_Role_RoleName] ON dbo.[Role] ([RoleName]);
CREATE UNIQUE INDEX [UQ_User_Email] ON dbo.[User] ([Email]);
CREATE UNIQUE INDEX [UQ_Category_CategoryName] ON dbo.[Category] ([CategoryName]);
CREATE UNIQUE INDEX [UQ_Specialty_SpecialtyName] ON dbo.[Specialty] ([SpecialtyName]);
CREATE UNIQUE INDEX [UQ_DoctorProfile_UserID] ON dbo.[DoctorProfile] ([UserID]);
CREATE UNIQUE INDEX [UQ_NurseProfile_UserID] ON dbo.[NurseProfile] ([UserID]);
CREATE UNIQUE INDEX [UQ_Pharmacy_UserID] ON dbo.[Pharmacy] ([UserID]);
CREATE UNIQUE INDEX [UQ_Cart_UserID] ON dbo.[Cart] ([UserID]);
CREATE UNIQUE INDEX [UQ_AIUsage_UserID] ON dbo.[AIUsage] ([UserID]);
CREATE UNIQUE INDEX [UQ_CartItem_CartID_ProductID] ON dbo.[CartItem] ([CartID],[ProductID]);
CREATE UNIQUE INDEX [UQ_PharmacyMedicine_PharmacyID_MedicineID] ON dbo.[PharmacyMedicine] ([PharmacyID],[MedicineID]);
CREATE UNIQUE INDEX [UQ_DoctorSchedule_DoctorID_DayOfWeek] ON dbo.[DoctorSchedule] ([DoctorID],[DayOfWeek]);
CREATE UNIQUE INDEX [UQ_NurseSchedule_NurseID_DayOfWeek] ON dbo.[NurseSchedule] ([NurseID],[DayOfWeek]);
-- Academic demonstration only: all five accounts use Demo123! (hashed, never plaintext in User).
SET IDENTITY_INSERT dbo.[Role] ON;
INSERT dbo.[Role](RoleID,RoleName) VALUES(1,N''Patient''),(2,N''Doctor''),(3,N''Nurse''),(4,N''Pharmacy''),(5,N''Admin'');
SET IDENTITY_INSERT dbo.[Role] OFF;
SET IDENTITY_INSERT dbo.[User] ON;
INSERT dbo.[User](UserID,RoleID,FullName,Email,PasswordHash,Phone,IsActive) VALUES
(1,1,N''Demo Patient'',''patient@careplus.test'',''AQAAAAIAAYagAAAAED/Rb0nIbBxYglk/HyxTdKwXqiFhwmUSXB0/dkjHZbSI4LU6L48AvVElyn7AOpIHPQ=='',''0790000001'',1),
(2,2,N''Demo Doctor'',''doctor@careplus.test'',''AQAAAAIAAYagAAAAEOwWBz4oORL1+D1UWO/ok3w80ylrdLxNOyYHTWJBEPVwjaX3uprI91sGKiFqgkgcYw=='',''0790000002'',1),
(3,3,N''Demo Nurse'',''nurse@careplus.test'',''AQAAAAIAAYagAAAAEMAQN6I2BieNw229lE7iJ4f4CpMfCjewfzneCxB8Tz+GpMJuY8EDmi8pWWU84t7I/g=='',''0790000003'',1),
(4,4,N''Demo Pharmacy'',''pharmacy@careplus.test'',''AQAAAAIAAYagAAAAEFXVIRtk6mMFlNo0dmOhGThMGPtoPdWfOm8SJEPMUQnGi8/o9rfqQIDM/4UeMS56Vg=='',''0790000004'',1),
(5,5,N''Demo Administrator'',''admin@careplus.test'',''AQAAAAIAAYagAAAAEB2hpH86OfNHO959N/qtEGTvBOyzkITmrWARoMX7Jsef+phYcL70bP1V76AIkOpLNw=='',''0790000005'',1);
SET IDENTITY_INSERT dbo.[User] OFF;
INSERT dbo.Specialty(SpecialtyName) VALUES(N''General Practitioner''),(N''Dentistry''),(N''Cardiology'');
DECLARE @specialty INT=(SELECT MIN(SpecialtyID) FROM dbo.Specialty);
INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable) VALUES(2,@specialty,N''Demo Clinic'',N''Demonstration address, Amman'',30,1);
DECLARE @doctor INT=SCOPE_IDENTITY();
INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable) VALUES(3,N''Amman'',20,1);
DECLARE @nurse INT=SCOPE_IDENTITY();
INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive) VALUES(4,N''Demo Pharmacy'',N''Demonstration address, Amman'',1,1);
DECLARE @pharmacy INT=SCOPE_IDENTITY();
INSERT dbo.DoctorSchedule(DoctorID,DayOfWeek,StartTime,EndTime) SELECT @doctor,day,''08:00'',''20:00'' FROM(VALUES(1),(2),(3),(4),(5),(6),(7))d(day);
INSERT dbo.NurseSchedule(NurseID,DayOfWeek,StartTime,EndTime) SELECT @nurse,day,''08:00'',''20:00'' FROM(VALUES(1),(2),(3),(4),(5),(6),(7))d(day);
INSERT dbo.CareService(ServiceName,Description,IsActive) VALUES(N''Home Nursing Visit'',N''Academic demo home care'',1),(N''Companion Care Visit'',N''Academic demo companion care'',1);
INSERT dbo.CarePlusUserProfile(UserID,Details) VALUES(1,N''{}''),(2,N''{"specialty":"General Practitioner","experience":5}''),(3,N''{}''),(4,N''{}''),(5,N''{}'');
UPDATE dbo.CarePlusUserProfile SET Details=(SELECT 5 experience,N''Home nursing'' specialty,JSON_QUERY((SELECT CareServiceID id FROM dbo.CareService FOR JSON PATH)) careServices FOR JSON PATH,WITHOUT_ARRAY_WRAPPER) WHERE UserID=3;
DECLARE @serviceIds NVARCHAR(MAX)=(SELECT ''[''+STRING_AGG(CONVERT(varchar(12),CareServiceID),'','')+'']'' FROM dbo.CareService);
UPDATE dbo.CarePlusUserProfile SET Details=JSON_MODIFY(Details,''$.careServiceIds'',JSON_QUERY(@serviceIds)) WHERE UserID=3;
INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,UniversityName,GraduationYear,LicenseNumber,LicenseExpiresAt,ReviewedByUserID,ReviewedAt,SubmittedAt)
SELECT UserID,RoleID,N''Approved'',N''Demo College'',2020,N''DEMO-ONLY-''+CONVERT(varchar(10),UserID),DATEADD(year,2,CAST(SYSUTCDATETIME() AS date)),5,SYSUTCDATETIME(),SYSUTCDATETIME() FROM dbo.[User] WHERE UserID IN(2,3,4);
INSERT dbo.CommissionRule(ServiceType,RatePercent,EffectiveFrom,IsActive) VALUES(N''Care'',20,SYSUTCDATETIME(),1),(N''Appointment'',20,SYSUTCDATETIME(),1),(N''Pharmacy'',20,SYSUTCDATETIME(),1),(N''Store'',0,SYSUTCDATETIME(),1);
INSERT dbo.Category(CategoryName) VALUES(N''Medical Devices''),(N''First Aid'');
DECLARE @category INT=(SELECT MIN(CategoryID) FROM dbo.Category);
INSERT dbo.Product(CategoryID,ProductName,Description,UnitPrice,StockQuantity,IsActive) VALUES(@category,N''Demo digital thermometer'',N''Academic test catalogue item'',7.5,50,1),(@category,N''Demo first-aid kit'',N''Academic test catalogue item'',12,30,1);
INSERT dbo.Medicine(MedicineName,Strength,DosageForm,IsActive) VALUES(N''Paracetamol'',N''500 mg'',N''Tablet'',1);
DECLARE @medicine INT=SCOPE_IDENTITY();
INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed) VALUES(@pharmacy,@medicine,2.5,1);
DECLARE @listing INT=SCOPE_IDENTITY();
INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable) VALUES(@listing,N''DEMO-BATCH'',DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),100);
INSERT dbo.Address(UserID,AddressLabel,City,Area,Street,IsDefault) VALUES(1,N''Demo address'',N''Amman'',N''Demo area'',N''Demo street'',1);
INSERT dbo.Notification(UserID,Title,Message,IsRead) SELECT UserID,N''Welcome to CarePlus'',N''Academic demonstration account. No real payments or verified professional documents are included.'',0 FROM dbo.[User];
COMMIT TRANSACTION;
END TRY BEGIN CATCH IF @@TRANCOUNT>0 ROLLBACK TRANSACTION; THROW; END CATCH;';
    EXEC sys.sp_executesql @SetupSql;
    PRINT 'Academic database created. Do not run Update-Database against this baseline.';
END;
