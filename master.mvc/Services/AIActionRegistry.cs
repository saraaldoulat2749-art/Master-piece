namespace CarePlus.Mvc.Services;

public sealed record AIActionDefinition(string Name, bool RequiresConfirmation, string Permission);

public sealed class AIActionRegistry
{
    private static readonly IReadOnlyDictionary<string, AIActionDefinition> Definitions = new Dictionary<string, AIActionDefinition>(StringComparer.OrdinalIgnoreCase)
    {
        ["SearchDoctors"] = new("SearchDoctors", false, "authenticated"),
        ["GetDoctorDetails"] = new("GetDoctorDetails", false, "authenticated"),
        ["GetAvailableSlots"] = new("GetAvailableSlots", false, "authenticated"),
        ["BookAppointment"] = new("BookAppointment", true, "patient"),
        ["GetMyAppointments"] = new("GetMyAppointments", false, "patient-read"),
        ["CancelAppointment"] = new("CancelAppointment", true, "patient"),
        ["RescheduleAppointment"] = new("RescheduleAppointment", true, "patient")
        , ["SearchProducts"] = new("SearchProducts", false, "patient-read")
        , ["CheckoutStore"] = new("CheckoutStore", true, "patient")
        , ["GetMyOrders"] = new("GetMyOrders", false, "patient-read")
        , ["CancelStoreOrder"] = new("CancelStoreOrder", true, "patient")
        , ["CreateCareRequest"] = new("CreateCareRequest", true, "patient")
        , ["CancelCareRequest"] = new("CancelCareRequest", true, "patient")
        , ["GetNotifications"] = new("GetNotifications", false, "patient-read")
        , ["GetCart"] = new("GetCart", false, "patient-read")
        , ["CreatePharmacyOrder"] = new("CreatePharmacyOrder", true, "unavailable")
        , ["CancelPharmacyOrder"] = new("CancelPharmacyOrder", true, "patient")
        , ["SearchPharmacies"] = new("SearchPharmacies", false, "patient-read")
        , ["GetMyCareRequests"] = new("GetMyCareRequests", false, "patient-read")
        , ["GetProfile"] = new("GetProfile", false, "patient-read")
        , ["GetCareServices"] = new("GetCareServices", false, "patient-read")
        , ["AddToCart"] = new("AddToCart", false, "patient")
        , ["UpdateCartQuantity"] = new("UpdateCartQuantity", false, "patient")
        , ["RemoveFromCart"] = new("RemoveFromCart", false, "patient")
        , ["UpdateProfile"] = new("UpdateProfile", true, "patient")
        , ["MarkNotificationRead"] = new("MarkNotificationRead", false, "patient")
    };
    public bool TryGet(string name, out AIActionDefinition definition) => Definitions.TryGetValue(name, out definition!);
    public IReadOnlyCollection<string> Names => Definitions.Keys.ToArray();
    public static bool AllowsRole(AIActionDefinition definition, string role) => definition.Permission switch
    {
        "unavailable" => false,
        "patient" or "patient-read" => string.Equals(role, "Patient", StringComparison.OrdinalIgnoreCase),
        "authenticated" => !string.IsNullOrWhiteSpace(role),
        _ => false
    };
}
