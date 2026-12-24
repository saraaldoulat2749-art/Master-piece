using System.Text.Json;
using CarePlus.Mvc.DTOs;

namespace CarePlus.Mvc.Services;

public sealed partial class AIService
{
    private async Task<AIChatResponse?> PatientConversationAsync(int userId, string message, bool ar, CancellationToken token)
    {
        var state = StateFor(userId);
        if (state.ExpiresAt < DateTime.UtcNow) { state.SelectingCancellation = false; state.SelectingReschedule = false; state.RescheduleAppointmentId = null; }

        if ((AIConversationIntent.RescheduleAppointment(message) && !message.Any(char.IsDigit)) ||
            state.SelectingReschedule && AIConversationIntent.Position(message) > 0)
        {
            var read = await actions.ExecuteAsync(userId, false, new("GetMyAppointments", JsonSerializer.SerializeToElement(new { })), token);
            if (!read.Success) return new("CarePlusAction", ar ? "تعذر تحميل مواعيدك." : "Your appointments could not be loaded.", true);
            var data = JsonSerializer.SerializeToElement(read.Data);
            var all = data.ValueKind == JsonValueKind.Array ? data.EnumerateArray().ToArray() : [];
            var eligible = all.Where(a => a.TryGetProperty("status", out var s) && s.GetString() is "Requested" or "Pending" or "Accepted").ToArray();
            var position = AIConversationIntent.Position(message);
            var prior = state.ActiveContext == "Appointment" ? state.DisplayedEntities.Where(e => e.Kind == "Appointment").ToArray() : [];
            int? selectedId = position > 0 && prior.Length > 0
                ? position <= prior.Length ? prior[position - 1].Id : null
                : position > 0 && position <= eligible.Length ? eligible[position - 1].GetProperty("id").GetInt32() : null;
            if (selectedId is int id)
            {
                var selected = eligible.FirstOrDefault(a => a.GetProperty("id").GetInt32() == id);
                if (selected.ValueKind == JsonValueKind.Undefined)
                    return new("CarePlusAction", ar ? "هذا الموعد لا يمكن تغييره بحالته الحالية." : "This appointment cannot be rescheduled in its current status.");
                var doctorId = selected.GetProperty("doctorId").GetInt32();
                var doctor = (await appointments.SearchDoctorsAsync(null, null, token)).FirstOrDefault(d => d.DoctorID == doctorId);
                if (doctor is null) return new("CarePlusAction", ar ? "الطبيب غير متاح حالياً لتغيير الموعد." : "The doctor is currently unavailable for rescheduling.");
                state.SelectingReschedule = false; state.RescheduleAppointmentId = id;
                state.ActiveContext = "Doctor"; state.DoctorId = doctorId;
                state.Doctors = new() { [doctorId] = doctor.DoctorName };
                state.DoctorSpecialties = new() { [doctorId] = doctor.SpecialtyName };
                state.DoctorFees = new() { [doctorId] = doctor.ConsultationFee };
                state.AvailableSlotsByDate.Clear();
                return await DisplayAvailabilityAsync(userId, state, JordanToday(), 7, ar, token);
            }
            state.SelectingReschedule = eligible.Length > 0;
            state.ActiveContext = "Appointment"; state.ExpiresAt = DateTime.UtcNow.AddMinutes(15);
            state.DisplayedEntities = eligible.Select(a => new AIConversationState.ContextEntity("Appointment",
                a.GetProperty("id").GetInt32(), a.GetProperty("doctor").GetString() ?? "")).ToList();
            return new("CarePlusAction", eligible.Length == 0
                ? (ar ? "لا توجد مواعيد قابلة للتغيير حالياً." : "You have no appointments eligible for rescheduling.")
                : (ar ? "اختر الموعد الذي تريد تغييره." : "Choose the appointment to reschedule."),
                false, null, new { type = "MyAppointments", records = eligible });
        }

        if (AIConversationIntent.CancelAppointment(message) && !message.Any(char.IsDigit) && !(state.SelectingCancellation && AIConversationIntent.Position(message) > 0))
        {
            var read = await actions.ExecuteAsync(userId, false, new("GetMyAppointments", JsonSerializer.SerializeToElement(new { })), token);
            if (!read.Success) return new("CarePlusAction", ar ? "تعذر تحميل مواعيدك." : "Your appointments could not be loaded.", true);
            var rows = JsonSerializer.SerializeToElement(read.Data);
            var previous = state.ActiveContext == "Appointment" ? state.DisplayedEntities.Where(e => e.Kind == "Appointment").ToArray() : [];
            var eligible = rows.ValueKind == JsonValueKind.Array ? rows.EnumerateArray().Where(row =>
                row.TryGetProperty("status", out var status) && status.GetString() is "Requested" or "Pending" or "Accepted" or "Confirmed").ToArray() : [];
            state.SelectingCancellation = eligible.Length > 0;
            state.ActiveContext = "Appointment";
            state.DisplayedEntities = eligible.Select(row => new AIConversationState.ContextEntity("Appointment",
                row.GetProperty("id").GetInt32(), row.TryGetProperty("doctor", out var doctor) ? doctor.GetString() ?? "" : "")).ToList();
            state.ExpiresAt = DateTime.UtcNow.AddMinutes(15);
            var requestedPosition = AIConversationIntent.Position(message);
            if (requestedPosition > 0 && previous.Length > 0)
            {
                if (requestedPosition > previous.Length || !eligible.Any(a => a.GetProperty("id").GetInt32() == previous[requestedPosition - 1].Id))
                    return new("CarePlusAction", ar ? "الموعد المشار إليه غير قابل للإلغاء بحالته الحالية." : "The referenced appointment cannot be cancelled in its current status.");
                var referenced = previous[requestedPosition - 1];
                state.SelectingCancellation = false;
                return await PrepareChatAsync(userId, "CancelAppointment", JsonSerializer.SerializeToElement(new { appointmentId = referenced.Id }),
                    referenced.Name + " #" + referenced.Id, token);
            }
            if (requestedPosition > 0 && requestedPosition <= eligible.Length)
            {
                var selected = state.DisplayedEntities[requestedPosition - 1];
                state.SelectingCancellation = false;
                return await PrepareChatAsync(userId, "CancelAppointment",
                    JsonSerializer.SerializeToElement(new { appointmentId = selected.Id }), selected.Name + " #" + selected.Id, token);
            }
            return new("CarePlusAction", eligible.Length == 0
                ? (ar ? "لا توجد مواعيد قابلة للإلغاء حالياً." : "You have no appointments eligible for cancellation.")
                : (ar ? "اختر الموعد الذي تريد إلغاءه. سأطلب تأكيدك قبل الإلغاء." : "Choose the appointment to cancel. I will ask for confirmation first."),
                false, null, new { type = "MyAppointments", records = eligible });
        }
        if (state.SelectingCancellation && state.ExpiresAt >= DateTime.UtcNow)
        {
            var position = AIConversationIntent.Position(message);
            if (position > 0 && (AIConversationIntent.OrdinalReference(message) || AIConversationIntent.CancelAppointment(message)))
            {
                var candidates = state.DisplayedEntities.Where(e => e.Kind == "Appointment").ToArray();
                if (position > candidates.Length) return new("CarePlusAction", ar ? "اختر موعداً من القائمة." : "Choose an appointment from the list.", true);
                state.SelectingCancellation = false;
                var selected = candidates[position - 1];
                return await PrepareChatAsync(userId, "CancelAppointment",
                    JsonSerializer.SerializeToElement(new { appointmentId = selected.Id }), selected.Name + " #" + selected.Id, token);
            }
        }
        if (state.CareStage is not null && state.ExpiresAt >= DateTime.UtcNow)
        {
            var ongoing = await TransactionalChatAsync(userId, message, token, ar);
            if (ongoing is not null) return ongoing;
        }
        var nursingService = AIConversationIntent.NursingService(message);
        if (nursingService == "clinic")
        {
            return new("CarePlusAction", ar
                ? "مسار الحجز الحالي يدعم التمريض المنزلي والمرافقة في المستشفى. لا تتوفر خدمة حجز تمريض في العيادة عبر نبضة حالياً."
                : "The current booking service supports home nursing and hospital companion visits. Clinic nursing booking is not currently available.");
        }
        if (nursingService is "Home care" or "Hospital companion")
        {
            var services = await actions.ExecuteAsync(userId, false, new("GetCareServices", JsonSerializer.SerializeToElement(new { })), token);
            if (!services.Success) return new("CarePlusAction", ar ? "تعذر تحميل خدمات الرعاية." : "Care services could not be loaded.", true);
            state.CareStage = null;
            state.SelectingCancellation = false;
            state.ActiveContext = "CareService";
            var catalog = JsonSerializer.SerializeToElement(services.Data);
            var serviceName = nursingService == "Home care" ? "Home Nursing Visit" : "Companion Care Visit";
            var homeServices = catalog.ValueKind == JsonValueKind.Array ? catalog.EnumerateArray()
                .Where(s => s.TryGetProperty("name", out var name) && name.GetString() == serviceName).ToArray() : [];
            if (homeServices.Length > 0)
            {
                state.CareStage = "schedule";
                state.Parameters = JsonSerializer.SerializeToElement(new { service = nursingService });
            }
            return new("CarePlusAction", homeServices.Length == 0
                ? (ar ? "هذه الخدمة غير متاحة حالياً." : "This care service is not currently available.")
                : ar ? "اختر تاريخ الزيارة ووقتها ومدتها لعرض الممرضين المتاحين."
                : "Choose a date, time and duration to view available nurses.",
                false, null, new { type = homeServices.Length > 0 ? "CareSchedule" : "CareServices", records = homeServices });
        }
        if (AIConversationIntent.NearbyPharmacy(message))
        {
            var previousMedicine = state.ActiveContext == "Pharmacy" && state.ExpiresAt >= DateTime.UtcNow ? state.LastMedicine : null;
            state.ActiveContext = "Pharmacy";
            state.ExpiresAt = DateTime.UtcNow.AddMinutes(15);
            return new("CarePlusAction", ar ? "شارك موقعك بإذنك لترتيب الصيدليات الأقرب إليك."
                : "Share your location with permission to sort pharmacies by distance.", false, null,
                new { type = "PharmacyQuery", medicine = previousMedicine ?? "", sort = "distance",
                    radiusKm = AIConversationIntent.PharmacyRadiusKm(message) });
        }
        if (AIMedicationLookupIntent.TryParse(message, out var medicine))
        {
            var area = PharmacyLocationPolicy.RequestedCity(message);
            state.LastMedicine = medicine;
            state.ActiveContext = "Pharmacy";
            state.ExpiresAt = DateTime.UtcNow.AddMinutes(15);
            var search = await actions.ExecuteAsync(userId, false, new("SearchPharmacies",
                JsonSerializer.SerializeToElement(new { medicines = medicine, area })), token);
            if (search.Success && search.Data is PharmacySearchResponse { Pharmacies.Count: 0 })
                return new("CarePlusAction", ar ? "لم أجد صيدليات لديها الدواء في المنطقة المطلوبة حالياً." :
                    "No pharmacies in the requested area currently stock this medicine.", false, null,
                    new { type = "PharmacySearch", result = search.Data, medicine, area });
            return new("CarePlusAction", search.Success
                ? (ar ? "هذه نتائج الصيدليات التي لديها الدواء في المخزون الحالي." : "These pharmacies list the medicine in stock.")
                : (ar ? "تعذر البحث في مخزون الصيدليات الآن." : "Pharmacy inventory is unavailable right now."),
                !search.Success, null, new { type = "PharmacySearch", result = search.Data, medicine, area });
        }
        if (state.ActiveContext == "Doctor" && state.Doctors.Count > 0 && state.ExpiresAt >= DateTime.UtcNow
            && (AIConversationIntent.DoctorFollowup(message) || AIConversationIntent.ContextReference(message) || AIConversationIntent.OrdinalReference(message)
                || AIConversationIntent.DoctorComparison(message) is not null || AIConversationIntent.RequestedDay(message, JordanToday()) is not null))
            return await BookingFollowupAsync(userId, message, token, ar);
        return null;
    }
}
