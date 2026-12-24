using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;
namespace CarePlus.Mvc.Data;
public sealed partial class CarePlusDbContext
{
    private static void ConfigureWorkflows(ModelBuilder builder)
    {
        builder.Entity<PublicAnnouncement>(entity => {
            entity.ToTable("PublicAnnouncement", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.SubmissionId).IsUnique();
            entity.Property(x => x.TitleEn).HasMaxLength(150);
            entity.Property(x => x.TitleAr).HasMaxLength(150);
            entity.Property(x => x.BodyEn).HasMaxLength(5000);
            entity.Property(x => x.BodyAr).HasMaxLength(5000);
        });
        builder.Entity<ContactMessage>(entity => {
            entity.ToTable("ContactMessage", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.SubmissionId).IsUnique();
            entity.HasIndex(x => new { x.CreatedAt, x.Id });
            entity.Property(x => x.SenderName).HasMaxLength(150).IsRequired();
            entity.Property(x => x.SenderEmail).HasMaxLength(254).IsRequired();
            entity.Property(x => x.Subject).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Body).HasMaxLength(5000).IsRequired();
            entity.Property(x => x.Type).HasMaxLength(20).IsRequired();
            entity.Property(x => x.PublicExcerpt).HasMaxLength(600);
            entity.HasMany(x => x.Replies).WithOne().HasForeignKey(x => x.ContactMessageId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<ContactReply>(entity => {
            entity.ToTable("ContactReply", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.SubmissionId).IsUnique();
            entity.Property(x => x.Body).HasMaxLength(5000).IsRequired();
            entity.Property(x => x.DeliveryStatus).HasMaxLength(20).IsRequired();
        });
        builder.Entity<ActivityLog>(entity => {
            entity.ToTable("ActivityLog", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.ActivityLogID);
            entity.Property(x => x.Action).HasMaxLength(150);
            entity.Property(x => x.TargetType).HasMaxLength(80);
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<Address>(entity => {
            entity.ToTable("Address", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.AddressID);
            entity.Property(x => x.AddressLabel).HasMaxLength(50);
            entity.Property(x => x.City).HasMaxLength(80);
            entity.Property(x => x.Area).HasMaxLength(100);
            entity.Property(x => x.Street).HasMaxLength(150);
            entity.Property(x => x.BuildingNumber).HasMaxLength(30);
            entity.Property(x => x.AdditionalDetails).HasMaxLength(500);
            entity.Property(x => x.IsDefault).HasDefaultValueSql("((0))").ValueGeneratedNever();
        });
        builder.Entity<AIConversation>(entity => {
            entity.ToTable("AIConversation", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.ConversationID);
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<AIMessage>(entity => {
            entity.ToTable("AIMessage", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.MessageID);
            entity.Property(x => x.SenderRole).HasMaxLength(20);
            entity.Property(x => x.SentAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<AIUsage>(entity => {
            entity.ToTable("AIUsage", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.AIUsageID);
            entity.Property(x => x.FreeSendsUsed).HasDefaultValueSql("((0))");
            entity.Property(x => x.UpdatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<AIUsageRequest>(entity => {
            entity.ToTable("AIUsageRequest", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.AIUsageRequestID);
            entity.Property(x => x.RequestKey).HasMaxLength(50).IsRequired();
            entity.Property(x => x.Status).HasMaxLength(20).IsRequired();
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
            entity.HasIndex(x => new { x.UserID, x.RequestKey }).IsUnique().HasDatabaseName("UQ_AIUsageRequest_User_RequestKey");
            entity.HasIndex(x => new { x.UserID, x.Status, x.CountsFree }).HasDatabaseName("IX_AIUsageRequest_Reservations");
        });
        builder.Entity<Appointment>(entity => {
            entity.ToTable("Appointment", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.AppointmentID);
            entity.Property(x => x.ConsultationFee).HasPrecision(12, 2);
            entity.Property(x => x.DepositAmount).HasPrecision(12, 2);
            entity.Property(x => x.DepositAmount).HasDefaultValueSql("((0))");
            entity.Property(x => x.Status).HasMaxLength(25);
            entity.Property(x => x.Status).HasDefaultValueSql("(N'Pending')");
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<CareAssignment>(entity => {
            entity.ToTable("CareAssignment", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.AssignmentID);
            entity.Property(x => x.Decision).HasMaxLength(20);
            entity.Property(x => x.Decision).HasDefaultValueSql("(N'Pending')");
        });
        builder.Entity<CareRequest>(entity => {
            entity.ToTable("CareRequest", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.CareRequestID);
            entity.Property(x => x.VisitAddressSnapshot).HasMaxLength(700);
            entity.Property(x => x.ElderlyName).HasMaxLength(150);
            entity.Property(x => x.DurationHours).HasPrecision(5, 2);
            entity.Property(x => x.QuotedTotal).HasPrecision(12, 2);
            entity.Property(x => x.Status).HasMaxLength(25);
            entity.Property(x => x.Status).HasDefaultValueSql("(N'Pending')");
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<CareService>(entity => {
            entity.ToTable("CareService", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.CareServiceID);
            entity.Property(x => x.ServiceName).HasMaxLength(150);
            entity.Property(x => x.Description).HasMaxLength(1000);
            entity.Property(x => x.IsActive).HasDefaultValueSql("((1))").ValueGeneratedNever();
        });
        builder.Entity<CareVisit>(entity => {
            entity.ToTable("CareVisit", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.VisitID);
            entity.Property(x => x.Status).HasMaxLength(20);
            entity.Property(x => x.Status).HasDefaultValueSql("(N'Not Started')");
        });
        builder.Entity<Commission>(entity => {
            entity.ToTable("Commission", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.CommissionID);
            entity.Property(x => x.RateApplied).HasPrecision(5, 2);
            entity.Property(x => x.CommissionAmount).HasPrecision(12, 2);
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<CommissionRule>(entity => {
            entity.ToTable("CommissionRule", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.CommissionRuleID);
            entity.Property(x => x.ServiceType).HasMaxLength(40);
            entity.Property(x => x.RatePercent).HasPrecision(5, 2);
            entity.Property(x => x.EffectiveFrom).HasDefaultValueSql("(sysutcdatetime())");
            entity.Property(x => x.IsActive).HasDefaultValueSql("((1))").ValueGeneratedNever();
        });
        builder.Entity<DoctorProfile>(entity => {
            entity.ToTable("DoctorProfile", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.DoctorID);
            entity.Property(x => x.ClinicName).HasMaxLength(160);
            entity.Property(x => x.ClinicAddress).HasMaxLength(500);
            entity.Property(x => x.ConsultationFee).HasPrecision(12, 2);
            entity.Property(x => x.IsAvailable).HasDefaultValueSql("((1))").ValueGeneratedNever();
        });
        builder.Entity<DoctorSchedule>(entity => {
            entity.ToTable("DoctorSchedule", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.ScheduleID);
        });
        builder.Entity<DoctorTimeOff>(entity => {
            entity.ToTable("DoctorTimeOff", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.TimeOffID);
            entity.Property(x => x.Reason).HasMaxLength(300);
        });
        builder.Entity<Document>(entity => {
            entity.ToTable("Document", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.DocumentID);
            entity.Property(x => x.DocumentType).HasMaxLength(80);
            entity.Property(x => x.FileUrl).HasMaxLength(1000);
            entity.Property(x => x.VerificationStatus).HasMaxLength(25);
            entity.Property(x => x.VerificationStatus).HasDefaultValueSql("(N'Pending')");
            entity.Property(x => x.UploadedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<InventoryBatch>(entity => {
            entity.ToTable("InventoryBatch", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.BatchID);
            entity.Property(x => x.BatchNumber).HasMaxLength(100);
            entity.Property(x => x.QuantityAvailable).HasDefaultValueSql("((0))");
        });
        builder.Entity<Medicine>(entity => {
            entity.ToTable("Medicine", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.MedicineID);
            entity.Property(x => x.MedicineName).HasMaxLength(200);
            entity.Property(x => x.Strength).HasMaxLength(80);
            entity.Property(x => x.DosageForm).HasMaxLength(80);
            entity.Property(x => x.IsActive).HasDefaultValueSql("((1))").ValueGeneratedNever();
        });
        builder.Entity<Notification>(entity => {
            entity.ToTable("Notification", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.NotificationID);
            entity.Property(x => x.Title).HasMaxLength(200);
            entity.Property(x => x.Message).HasMaxLength(1500);
            entity.Property(x => x.IsRead).HasDefaultValueSql("((0))").ValueGeneratedNever();
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<NurseProfile>(entity => {
            entity.ToTable("NurseProfile", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.NurseID);
            entity.Property(x => x.ServiceArea).HasMaxLength(200);
            entity.Property(x => x.HourlyRate).HasPrecision(12, 2);
            entity.Property(x => x.IsAvailable).HasDefaultValueSql("((1))").ValueGeneratedNever();
        });
        builder.Entity<NurseSchedule>(entity => {
            entity.ToTable("NurseSchedule", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.NurseScheduleID);
        });
        builder.Entity<Payment>(entity => {
            entity.ToTable("Payment", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.PaymentID);
            entity.Property(x => x.Amount).HasPrecision(12, 2);
            entity.Property(x => x.AIPlan).HasMaxLength(40);
            entity.Property(x => x.PaymentMethod).HasMaxLength(40);
            entity.Property(x => x.Status).HasMaxLength(20);
            entity.Property(x => x.Status).HasDefaultValueSql("(N'Pending')");
            entity.Property(x => x.ProviderReference).HasMaxLength(160);
            entity.Property(x => x.GatewayMessageId).HasMaxLength(160);
            entity.Property(x => x.GatewayInstructionId).HasMaxLength(160);
            entity.Property(x => x.GatewayEndToEnd).HasMaxLength(160);
            entity.Property(x => x.GatewayStatus).HasMaxLength(80);
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<Pharmacy>(entity => {
            entity.ToTable("Pharmacy", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.PharmacyID);
            entity.Property(x => x.PharmacyName).HasMaxLength(200);
            entity.Property(x => x.AddressText).HasMaxLength(500);
            entity.Property(x => x.IsOpen).HasDefaultValueSql("((0))").ValueGeneratedNever();
            entity.Property(x => x.IsActive).HasDefaultValueSql("((1))").ValueGeneratedNever();
            entity.Property(x => x.Latitude).HasPrecision(9, 6);
            entity.Property(x => x.Longitude).HasPrecision(9, 6);
        });
        builder.Entity<PharmacyMedicine>(entity => {
            entity.ToTable("PharmacyMedicine", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.PharmacyMedicineID);
            entity.Property(x => x.Category).HasMaxLength(80);
            entity.Property(x => x.UnitPrice).HasPrecision(12, 2);
            entity.Property(x => x.IsListed).HasDefaultValueSql("((1))").ValueGeneratedNever();
        });
        builder.Entity<PharmacyOrder>(entity => {
            entity.ToTable("PharmacyOrder", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.PharmacyOrderID);
            entity.Property(x => x.DeliveryAddressSnapshot).HasMaxLength(700);
            entity.Property(x => x.TotalAmount).HasPrecision(12, 2);
            entity.Property(x => x.Status).HasMaxLength(25);
            entity.Property(x => x.Status).HasDefaultValueSql("(N'Pending')");
            entity.Property(x => x.DeliveryStatus).HasMaxLength(25);
            entity.Property(x => x.DeliveryStatus).HasDefaultValueSql("(N'Not Started')");
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
            entity.Property(x => x.DeliveryLatitude).HasPrecision(9, 6);
            entity.Property(x => x.DeliveryLongitude).HasPrecision(9, 6);
            entity.Property(x => x.DeliveryDistanceKm).HasPrecision(12, 6);
            entity.Property(x => x.DeliveryCategory).HasMaxLength(20);
            entity.Property(x => x.DeliveryFee).HasPrecision(10, 2);
        });
        builder.Entity<PharmacyOrderItem>(entity => {
            entity.ToTable("PharmacyOrderItem", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.PharmacyOrderItemID);
            entity.Property(x => x.UnitPriceAtOrder).HasPrecision(12, 2);
        });
        builder.Entity<ProductImage>(entity => {
            entity.ToTable("ProductImage", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.ProductImageID);
            entity.Property(x => x.ImageUrl).HasMaxLength(1000);
            entity.Property(x => x.IsPrimary).HasDefaultValueSql("((0))").ValueGeneratedNever();
            entity.Property(x => x.SortOrder).HasDefaultValueSql("((0))");
        });
        builder.Entity<ProfessionalApplication>(entity => {
            entity.ToTable("ProfessionalApplication", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.ApplicationID);
            entity.Property(x => x.Status).HasMaxLength(35);
            entity.Property(x => x.Status).HasDefaultValueSql("(N'Draft')");
            entity.Property(x => x.UniversityName).HasMaxLength(200);
            entity.Property(x => x.LicenseNumber).HasMaxLength(100);
            entity.Property(x => x.ReviewReason).HasMaxLength(1000);
            entity.Property(x => x.CreatedAt).HasDefaultValueSql("(sysutcdatetime())");
        });
        builder.Entity<Specialty>(entity => {
            entity.ToTable("Specialty", table => table.ExcludeFromMigrations());
            entity.HasKey(x => x.SpecialtyID);
            entity.Property(x => x.SpecialtyName).HasMaxLength(120);
        });
    }
}
