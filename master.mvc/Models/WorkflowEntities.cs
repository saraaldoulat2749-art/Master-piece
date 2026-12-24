namespace CarePlus.Mvc.Models;

public sealed class ActivityLog
{
    public int ActivityLogID { get; set; }
    public int? ActorUserID { get; set; }
    public string Action { get; set; } = "";
    public string? TargetType { get; set; }
    public int? TargetID { get; set; }
    public string? Details { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class Address
{
    public int AddressID { get; set; }
    public int UserID { get; set; }
    public string? AddressLabel { get; set; }
    public string City { get; set; } = "";
    public string Area { get; set; } = "";
    public string? Street { get; set; }
    public string? BuildingNumber { get; set; }
    public string? AdditionalDetails { get; set; }
    public bool IsDefault { get; set; }
}

public sealed class AIConversation
{
    public int ConversationID { get; set; }
    public int UserID { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? LastMessageAt { get; set; }
}

public sealed class AIMessage
{
    public int MessageID { get; set; }
    public int ConversationID { get; set; }
    public string SenderRole { get; set; } = "";
    public string MessageText { get; set; } = "";
    public DateTime SentAt { get; set; }
}

public sealed class AIUsage
{
    public int AIUsageID { get; set; }
    public int UserID { get; set; }
    public int FreeSendsUsed { get; set; }
    public DateTime? PaidAccessExpiresAt { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class AIUsageRequest
{
    public long AIUsageRequestID { get; set; }
    public int UserID { get; set; }
    public string RequestKey { get; set; } = "";
    public string Status { get; set; } = "Processing";
    public bool CountsFree { get; set; }
    public string? ResponseJson { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
}

public sealed class Appointment
{
    public int AppointmentID { get; set; }
    public int PatientUserID { get; set; }
    public int DoctorID { get; set; }
    public DateTime StartsAt { get; set; }
    public DateTime EndsAt { get; set; }
    public decimal ConsultationFee { get; set; }
    public decimal DepositAmount { get; set; }
    public DateTime? PaymentDueAt { get; set; }
    public string Status { get; set; } = "";
    public DateTime? CancelledAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class CareAssignment
{
    public int AssignmentID { get; set; }
    public int CareRequestID { get; set; }
    public int NurseID { get; set; }
    public string Decision { get; set; } = "";
    public DateTime? DecidedAt { get; set; }
    public DateTime? DepositDueAt { get; set; }
}

public sealed class CareRequest
{
    public int CareRequestID { get; set; }
    public int PatientUserID { get; set; }
    public int CareServiceID { get; set; }
    public int? PreferredNurseID { get; set; }
    public int? AddressID { get; set; }
    public string VisitAddressSnapshot { get; set; } = "";
    public string ElderlyName { get; set; } = "";
    public short? ElderlyAge { get; set; }
    public DateTime PreferredStartAt { get; set; }
    public decimal DurationHours { get; set; }
    public decimal QuotedTotal { get; set; }
    public string Status { get; set; } = "";
    public DateTime? CancelledAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class CareService
{
    public int CareServiceID { get; set; }
    public string ServiceName { get; set; } = "";
    public string? Description { get; set; }
    public bool IsActive { get; set; }
}

public sealed class CareVisit
{
    public int VisitID { get; set; }
    public int AssignmentID { get; set; }
    public DateTime? StartedAt { get; set; }
    public DateTime? EndedAt { get; set; }
    public string Status { get; set; } = "";
}

public sealed class Commission
{
    public int CommissionID { get; set; }
    public int PaymentID { get; set; }
    public int? CommissionRuleID { get; set; }
    public decimal RateApplied { get; set; }
    public decimal CommissionAmount { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class CommissionRule
{
    public int CommissionRuleID { get; set; }
    public string ServiceType { get; set; } = "";
    public int? ProviderUserID { get; set; }
    public decimal RatePercent { get; set; }
    public DateTime EffectiveFrom { get; set; }
    public bool IsActive { get; set; }
}

public sealed class DoctorProfile
{
    public int DoctorID { get; set; }
    public int UserID { get; set; }
    public int SpecialtyID { get; set; }
    public string ClinicName { get; set; } = "";
    public string ClinicAddress { get; set; } = "";
    public decimal ConsultationFee { get; set; }
    public bool IsAvailable { get; set; }
}

public sealed class DoctorSchedule
{
    public int ScheduleID { get; set; }
    public int DoctorID { get; set; }
    public byte DayOfWeek { get; set; }
    public TimeSpan StartTime { get; set; }
    public TimeSpan EndTime { get; set; }
    public TimeSpan? BreakStart { get; set; }
    public TimeSpan? BreakEnd { get; set; }
}

public sealed class DoctorTimeOff
{
    public int TimeOffID { get; set; }
    public int DoctorID { get; set; }
    public DateTime StartAt { get; set; }
    public DateTime EndAt { get; set; }
    public string? Reason { get; set; }
}

public sealed class Document
{
    public int DocumentID { get; set; }
    public int ApplicationID { get; set; }
    public string DocumentType { get; set; } = "";
    public string FileUrl { get; set; } = "";
    public string VerificationStatus { get; set; } = "";
    public DateTime UploadedAt { get; set; }
}

public sealed class InventoryBatch
{
    public int BatchID { get; set; }
    public int PharmacyMedicineID { get; set; }
    public string BatchNumber { get; set; } = "";
    public DateOnly ExpiresAt { get; set; }
    public int QuantityAvailable { get; set; }
}

public sealed class Medicine
{
    public int MedicineID { get; set; }
    public string MedicineName { get; set; } = "";
    public string? Strength { get; set; }
    public string? DosageForm { get; set; }
    public bool IsActive { get; set; }
}

public sealed class Notification
{
    public int NotificationID { get; set; }
    public int UserID { get; set; }
    public string Title { get; set; } = "";
    public string Message { get; set; } = "";
    public bool IsRead { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class NurseProfile
{
    public int NurseID { get; set; }
    public int UserID { get; set; }
    public string? ServiceArea { get; set; }
    public decimal HourlyRate { get; set; }
    public bool IsAvailable { get; set; }
}

public sealed class NurseSchedule
{
    public int NurseScheduleID { get; set; }
    public int NurseID { get; set; }
    public byte DayOfWeek { get; set; }
    public TimeSpan StartTime { get; set; }
    public TimeSpan EndTime { get; set; }
}

public sealed class Payment
{
    public int PaymentID { get; set; }
    public int UserID { get; set; }
    public int? AppointmentID { get; set; }
    public int? CareRequestID { get; set; }
    public int? PharmacyOrderID { get; set; }
    public int? StoreOrderID { get; set; }
    public int? AIUsageID { get; set; }
    public string? AIPlan { get; set; }
    public int? AIPlanDurationDays { get; set; }
    public decimal Amount { get; set; }
    public string? PaymentMethod { get; set; }
    public string Status { get; set; } = "";
    public string? ProviderReference { get; set; }
    public string? GatewayMessageId { get; set; }
    public string? GatewayInstructionId { get; set; }
    public string? GatewayEndToEnd { get; set; }
    public string? GatewayStatus { get; set; }
    public DateTime? PaidAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class Pharmacy
{
    public int PharmacyID { get; set; }
    public int UserID { get; set; }
    public string PharmacyName { get; set; } = "";
    public string AddressText { get; set; } = "";
    public bool IsOpen { get; set; }
    public bool IsActive { get; set; }
    public decimal? Latitude { get; set; }
    public decimal? Longitude { get; set; }
}

public sealed class PharmacyMedicine
{
    public int PharmacyMedicineID { get; set; }
    public int PharmacyID { get; set; }
    public int MedicineID { get; set; }
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string? Category { get; set; }
    public decimal UnitPrice { get; set; }
    public bool IsListed { get; set; }
}

public sealed class PharmacyOrder
{
    public int PharmacyOrderID { get; set; }
    public int PatientUserID { get; set; }
    public int PharmacyID { get; set; }
    public int? AddressID { get; set; }
    public string DeliveryAddressSnapshot { get; set; } = "";
    public decimal TotalAmount { get; set; }
    public string Status { get; set; } = "";
    public string DeliveryStatus { get; set; } = "";
    public DateTime? DeliveredAt { get; set; }
    public DateTime? CancelledAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public decimal? DeliveryLatitude { get; set; }
    public decimal? DeliveryLongitude { get; set; }
    public decimal? DeliveryDistanceKm { get; set; }
    public string? DeliveryCategory { get; set; }
    public decimal? DeliveryFee { get; set; }
}

public sealed class PharmacyOrderItem
{
    public int PharmacyOrderItemID { get; set; }
    public int PharmacyOrderID { get; set; }
    public int PharmacyMedicineID { get; set; }
    public int? BatchID { get; set; }
    public int Quantity { get; set; }
    public decimal UnitPriceAtOrder { get; set; }
}

public sealed class ProductImage
{
    public int ProductImageID { get; set; }
    public int ProductID { get; set; }
    public string ImageUrl { get; set; } = "";
    public bool IsPrimary { get; set; }
    public int SortOrder { get; set; }
}

public sealed class ProfessionalApplication
{
    public int ApplicationID { get; set; }
    public int UserID { get; set; }
    public int RequestedRoleID { get; set; }
    public string Status { get; set; } = "";
    public string? UniversityName { get; set; }
    public short? GraduationYear { get; set; }
    public string? LicenseNumber { get; set; }
    public DateOnly? LicenseExpiresAt { get; set; }
    public string? ReviewReason { get; set; }
    public int? ReviewedByUserID { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class Specialty
{
    public int SpecialtyID { get; set; }
    public string SpecialtyName { get; set; } = "";
}
