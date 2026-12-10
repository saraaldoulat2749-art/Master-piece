using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AIActionExecutor(AIActionRegistry registry, AIConfirmationService confirmations, AppointmentsService appointments, UserDataService reads, CarePlusDbContext db, StoreService store, CareRequestsService care, AccountStateService accountState, PharmacyService pharmacy, PharmacySearchService pharmacySearch, ILogger<AIActionExecutor> logger)
{
    public async Task<AIActionResult> ExecuteAsync(int userId, bool isAdmin, AIActionRequest request, CancellationToken token)
    {
        var auditAction = registry.TryGet(request.Action, out var registered) ? registered.Name : "Unknown";
        try
        {
            var result = await ExecuteCoreAsync(userId, isAdmin, request, token);
            logger.LogInformation("AI action {Action} for user {UserId}: {Outcome}", auditAction, userId, result.RequiresConfirmation ? "confirmation_requested" : result.Success ? "success" : "rejected");
            return result;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError("AI action {Action} failed for user {UserId}: {ErrorType}", auditAction, userId, ex.GetType().Name);
            return new(request.Action, false, "The action could not be completed. Please try again.");
        }
    }

    private async Task<AIActionResult> ExecuteCoreAsync(int userId, bool isAdmin, AIActionRequest request, CancellationToken token)
    {
        if (!registry.TryGet(request.Action, out var definition)) return new(request.Action, false, "This action is not available.");
        if (definition.Permission == "unavailable") return new(definition.Name, false, "AI-assisted medicine ordering is unavailable until prescription eligibility can be verified.");
        var role = await db.Users.AsNoTracking().Where(u => u.UserId == userId && u.IsActive).Select(u => u.Role.RoleName).SingleOrDefaultAsync(token);
        if (!AIActionRegistry.AllowsRole(definition, role ?? "")) return new(definition.Name, false, "You are not authorized to perform this action.");
        isAdmin = string.Equals(role, "Admin", StringComparison.OrdinalIgnoreCase);
        if (definition.RequiresConfirmation)
        {
            if (string.IsNullOrWhiteSpace(request.ConfirmationToken))
            {
                var pending = confirmations.Create(userId, definition.Name, request.Parameters);
                return new(definition.Name, false, "Please confirm this action before it is executed.", RequiresConfirmation: true, ConfirmationToken: pending.Token);
            }
            if (!confirmations.Consume(request.ConfirmationToken, userId, definition.Name, request.Parameters)) return new(definition.Name, false, "This confirmation is expired or no longer valid.");
        }
        try
        {
            var p = request.Parameters;
            switch (definition.Name)
            {
                case "SearchDoctors":
                    return new(definition.Name,true,"Doctors retrieved.",await appointments.SearchDoctorsAsync(SearchText(p,"specialty"),SearchText(p,"query"),token));
                case "GetAvailableSlots":
                    return new(definition.Name, true, "Available slots retrieved.", await appointments.AvailableAsync(RequiredInt(p, "doctorId"), Required(p, "date"), token));
                case "BookAppointment":
                    var booking = new BookingRequest(RequiredInt(p, "doctorId"), Required(p, "date"), Required(p, "time"));
                    var id = await appointments.BookAsync(userId, booking, token);
                    return new(definition.Name, true, "Appointment request created.", new { appointmentId = id, status = "Pending" });
                case "RescheduleAppointment":
                    var appointmentId = RequiredInt(p, "appointmentId");
                    var current = await reads.BootstrapAsync(userId, token);
                    var existing = current["appointments"]?.AsArray().FirstOrDefault(x => x?["id"]?.ToString() == appointmentId.ToString()) ?? throw new ArgumentException("Appointment not found or access denied.");
                    var moved = await appointments.BookAsync(userId, new BookingRequest(int.Parse(existing["doctorId"]!.ToString()), Required(p, "date"), Required(p, "time")), token, appointmentId);
                    return new(definition.Name, true, "Appointment rescheduled.", new { appointmentId = moved, status = "Pending" });
                case "GetMyAppointments":
                    var snapshot = await reads.BootstrapAsync(userId, token);
                    return new(definition.Name, true, "Appointments retrieved.", snapshot["appointments"] ?? new JsonArray());
                case "GetDoctorDetails":
                    var doctorId = RequiredInt(p, "doctorId");
                    var details = await db.Database.SqlQueryRaw<DoctorDetails>("SELECT d.DoctorID, d.ConsultationFee, s.SpecialtyName, u.FullName AS DoctorName, d.ClinicName, d.ClinicAddress FROM dbo.DoctorProfile d JOIN dbo.Specialty s ON s.SpecialtyID=d.SpecialtyID JOIN dbo.[User] u ON u.UserID=d.UserID WHERE d.DoctorID=@p0 AND d.IsAvailable=1 AND u.IsActive=1 AND EXISTS (SELECT 1 FROM dbo.ProfessionalApplication a WHERE a.UserID=u.UserID AND a.RequestedRoleID=u.RoleID AND a.Status='Approved' AND a.LicenseExpiresAt>=CONVERT(date, GETDATE()))", doctorId).SingleOrDefaultAsync(token) ?? throw new ArgumentException("Doctor not found.");
                    return new(definition.Name, true, "Doctor details retrieved.", details);
                case "SearchProducts":
                    var query = p.TryGetProperty("query", out var q) ? q.GetString() ?? "" : "";
                    var products = await db.Products.AsNoTracking()
                        .Where(product => product.IsActive && (string.IsNullOrWhiteSpace(query)
                            || product.ProductName.Contains(query) || product.Description.Contains(query)))
                        .OrderBy(product => product.ProductName).Take(20)
                        .Select(product => new { id = product.ProductId, name = product.ProductName,
                            category = product.CategoryId, price = product.UnitPrice,
                            quantity = product.StockQuantity, description = product.Description,
                            inStock = product.StockQuantity > 0 })
                        .ToArrayAsync(token);
                    return new(definition.Name, true, "Products retrieved.", products);
                case "CheckoutStore":
                    var order = await store.CheckoutAsync(userId, StoreRequestAdapter.Checkout(p), token);
                    return new(definition.Name, true, "Order created and awaiting payment.", StoreService.OrderRecord(order));
                case "GetMyOrders":
                    var orderSnapshot = await reads.BootstrapAsync(userId, token);
                    return new(definition.Name, true, "Orders retrieved.", orderSnapshot["orders"] ?? new JsonArray());
                case "CancelStoreOrder":
                    var cancelledOrder = await store.CancelAsync(userId, RequiredInt(p, "orderId"), token);
                    return new(definition.Name, true, "Order cancelled.", StoreService.OrderRecord(cancelledOrder));
                case "CreateCareRequest":
                    var careId = await care.CreateAsync(userId, new CareBookingRequest(RequiredInt(p, "nurseId"), Required(p, "date"), Required(p, "time"), p.GetProperty("duration").GetDecimal(), Required(p, "elderlyName"), Required(p, "address"), Required(p, "service")), token);
                    return new(definition.Name, true, "Care request created.", new { careRequestId = careId, status = "Pending" });
                case "CancelCareRequest":
                    var careCancelled = await care.ChangeAsync(userId, isAdmin, RequiredInt(p, "careRequestId"), new StatusRequest("Cancelled", "Cancelled by patient through CarePlus AI"), token);
                    return new(definition.Name, true, "Care request cancelled.", new { careRequestId = careCancelled, status = "Cancelled" });
                case "GetNotifications":
                case "CreatePharmacyOrder":
                    if(definition.Name=="CreatePharmacyOrder") return new(definition.Name,false,"AI-assisted medicine ordering is unavailable until CarePlus can classify prescription requirements and validate an approved prescription for this patient.");
                    var notificationSnapshot = await reads.BootstrapAsync(userId, token);
                    return new(definition.Name, true, "Notifications retrieved.", notificationSnapshot["notifications"] ?? new JsonArray());
                case "CancelPharmacyOrder":
                    return new(definition.Name,true,"Pharmacy order cancelled.",new {orderId=await pharmacy.ChangeOrderAsync(userId,false,RequiredInt(p,"orderId"),new StatusRequest("Cancelled"),token)});
                case "SearchPharmacies":
                    return new(definition.Name, true, "Pharmacies retrieved.", await pharmacySearch.SearchAsync(new PharmacySearchRequest
                    {
                        Area = p.TryGetProperty("area", out var area) ? area.GetString() : null,
                        Medicines = p.TryGetProperty("medicines", out var medicines) ? medicines.GetString() : null
                    }, token));
                case "GetMyCareRequests":
                case "GetProfile":
                case "GetCareServices":
                    var moduleSnapshot = await reads.BootstrapAsync(userId, token);
                    if (definition.Name == "GetCareServices") return new(definition.Name,true,"Available care services.",await db.Set<CarePlus.Mvc.Models.CareService>().AsNoTracking().Where(s=>s.IsActive).Select(s=>new {id=s.CareServiceID,name=s.ServiceName,description=s.Description}).ToListAsync(token));
                    if (definition.Name == "GetProfile") {
                        var own=moduleSnapshot["users"]?.AsArray().FirstOrDefault(u=>u?["id"]?.ToString()==userId.ToString())?.DeepClone() as JsonObject;
                        if(own is null)throw new ArgumentException("Profile not found.");
                        if(own["profileDetails"] is JsonObject personalDetails)foreach(var key in new[]{"dateOfBirth","gender","city","address","emergencyName","emergencyPhone","emergencyContact","avatarData"})
                            if(personalDetails[key] is not null)own[key]=personalDetails[key]!.DeepClone();
                        return new(definition.Name,true,"Your profile.",own);
                    }
                    return new(definition.Name,true,"Records retrieved.",moduleSnapshot[definition.Name=="SearchPharmacies"?"pharmacies":"careRequests"]?.DeepClone() ?? new JsonArray());
                case "GetCart": return new(definition.Name, true, "Cart retrieved.", await CartAsync(userId, token));
                case "AddToCart": return new(definition.Name, true, "Product added to cart.", await ChangeCartAsync(userId, RequiredInt(p, "productId"), p.TryGetProperty("quantity", out var aq) && aq.TryGetInt32(out var av) ? av : 1, false, token));
                case "UpdateCartQuantity": return new(definition.Name, true, "Cart updated.", await ChangeCartAsync(userId, RequiredInt(p, "productId"), RequiredInt(p, "quantity"), false, token));
                case "RemoveFromCart": return new(definition.Name, true, "Product removed from cart.", await ChangeCartAsync(userId, RequiredInt(p, "productId"), 0, true, token));
                case "UpdateProfile":
                    var profile = p.Deserialize<ProfileRequest>(new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? throw new ArgumentException("Invalid profile data.");
                    return new(definition.Name, true, "Profile updated.", await accountState.UpdateProfileAsync(userId, profile, token));
                case "MarkNotificationRead":
                    var notificationId = RequiredInt(p, "notificationId");
                    var changed = await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.Notification SET IsRead=1 WHERE NotificationID={notificationId} AND UserID={userId}", token);
                    if (changed == 0) throw new ArgumentException("Notification not found.");
                    return new(definition.Name, true, "Notification marked as read.", new { notificationId });
                case "CancelAppointment":
                    var cancelled = await appointments.ChangeAsync(userId, isAdmin, RequiredInt(p, "appointmentId"), new StatusRequest("Cancelled", "Cancelled by patient through CarePlus AI"), token);
                    return new(definition.Name, true, "Appointment cancelled.", new { appointmentId = cancelled, status = "Cancelled" });
                default:
                    return new(definition.Name, false, "This action is not yet connected to an execution handler.");
            }
        }
        catch (ArgumentException ex) { return new(definition.Name, false, ex.Message); }
        catch (UnauthorizedAccessException) { return new(definition.Name, false, "You are not authorized to perform this action."); }
    }
    private static string Required(JsonElement p, string name) => p.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(value.GetString()) ? value.GetString()! : throw new ArgumentException($"Missing {name}.");
    private static string? SearchText(JsonElement p,string name)
    {
        if(p.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)return null;
        if(p.ValueKind!=JsonValueKind.Object)throw new ArgumentException("Search parameters must be an object.");
        if(!p.TryGetProperty(name,out var value)||value.ValueKind==JsonValueKind.Null)return null;
        return value.ValueKind==JsonValueKind.String?value.GetString():throw new ArgumentException($"Invalid {name}.");
    }
    private static int RequiredInt(JsonElement p, string name) => p.TryGetProperty(name, out var value) && value.TryGetInt32(out var id) && id > 0 ? id : throw new ArgumentException($"Missing {name}.");
    private async Task<JsonArray> CartLinesAsync(int userId,CancellationToken token) {
        var saved=await db.UserStates.AsNoTracking().Where(s=>s.UserId==userId&&s.StateKey=="careplusCart").Select(s=>s.StateValue).SingleOrDefaultAsync(token);
        return string.IsNullOrEmpty(saved)?new JsonArray():JsonNode.Parse(saved) as JsonArray ?? throw new ArgumentException("Invalid saved cart.");
    }
    private async Task<object> CartAsync(int userId,CancellationToken token) {
        var lines=await CartLinesAsync(userId,token);var result=new List<object>();decimal total=0;
        foreach(var line in lines) {
            if(!int.TryParse((line?["product"]?["id"]??line?["id"])?.ToString(),out var id))throw new ArgumentException("Invalid cart product.");
            var quantity=line?["quantity"]?.GetValue<int>()??0;
            var product=await db.Products.AsNoTracking().SingleOrDefaultAsync(p=>p.ProductId==id&&p.IsActive,token)??throw new ArgumentException("Cart product unavailable.");
            if(quantity is <1 or >100)throw new ArgumentException("Invalid cart quantity.");
            total+=product.UnitPrice*quantity;result.Add(new {productId=id,name=product.ProductName,quantity,unitPrice=product.UnitPrice,total=product.UnitPrice*quantity,available=product.StockQuantity>=quantity});
        }
        return new {items=result,total};
    }
    private async Task<object> ChangeCartAsync(int userId,int productId,int quantity,bool remove,CancellationToken token) {
        var product=await db.Products.AsNoTracking().SingleOrDefaultAsync(p=>p.ProductId==productId&&p.IsActive,token)??throw new ArgumentException("Product not found.");
        if(!remove&&(quantity is <1 or >100 || quantity>product.StockQuantity))throw new ArgumentException("Invalid quantity or insufficient stock.");
        var lines=await CartLinesAsync(userId,token);
        var old=lines.FirstOrDefault(l=>(l?["product"]?["id"]??l?["id"])?.ToString()==productId.ToString());
        if(old is not null)lines.Remove(old);
        if(!remove)lines.Add(new JsonObject { ["product"]=JsonSerializer.SerializeToNode(StoreService.ProductRecord(product)),["quantity"]=quantity });
        await accountState.SaveAsync(userId,new StateRequest("careplusCart",lines.ToJsonString()),token);
        return await CartAsync(userId,token);
    }
    private sealed class DoctorDetails { public int DoctorID { get; set; } public decimal ConsultationFee { get; set; } public string SpecialtyName { get; set; } = ""; public string DoctorName { get; set; } = ""; public string ClinicName { get; set; } = ""; public string ClinicAddress { get; set; } = ""; }
}
