namespace CarePlus.Mvc.DTOs;

public sealed class DoctorSearchResult
{
    public int DoctorID { get; set; }
    public string DoctorName { get; set; } = "";
    public string SpecialtyName { get; set; } = "";
    public decimal ConsultationFee { get; set; }
    public string ClinicName { get; set; } = "";
    public string ClinicAddress { get; set; } = "";
}
