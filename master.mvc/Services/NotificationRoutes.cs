using Microsoft.AspNetCore.Routing;

namespace CarePlus.Mvc.Services;

public static class NotificationRoutes
{
    // Only destinations returned by NabdaNotificationService are accepted here.
    public static RouteValueDictionary Values(NotificationDestination destination)
    {
        var values = new RouteValueDictionary { ["area"] = destination.Area };
        if (destination.QueryKey is not null) values[destination.QueryKey] = destination.Id;
        if (destination.Area == "Doctor") values["page"] = "appointments";
        if (destination.Area == "Nurse") values["section"] = "requests";
        if (destination.Area == "Pharmacy") { values["section"] = "orders"; values["orderId"] = "p-" + destination.Id; }
        if (destination.QueryKey is "storeOrderId" or "pharmacyOrderId")
        {
            values.Remove(destination.QueryKey);
            values["orderId"] = (destination.QueryKey == "storeOrderId" ? "s-" : "p-") + destination.Id;
        }
        if (destination.Area == "Patient" && destination.Controller == "Profile" && destination.Action == "Index")
            values["tab"] = destination.QueryKey switch { "appointmentId" => "appointments", "requestId" => "care", "paymentId" => "invoices", _ => "orders" };
        return values;
    }
}
