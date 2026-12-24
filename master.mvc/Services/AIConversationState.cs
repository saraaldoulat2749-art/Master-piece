using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace CarePlus.Mvc.Services;

public sealed class AIConversationState : IDisposable
{
    private readonly MemoryCache states = new(new MemoryCacheOptions { SizeLimit = 5000 });
    private readonly object gate = new();
    public State? TryGet(int userId, string? conversationKey = null)
        => states.TryGetValue((userId, conversationKey ?? "default"), out State? state) ? state : null;
    public State Get(int userId, string? conversationKey = null)
    {
        var key = (userId, conversationKey ?? "default");
        lock (gate)
        {
            if (TryGet(userId, conversationKey) is State existing) return existing;
            if (states.Count >= 5000) states.Compact(0.1);
            var state = new State();
            states.Set(key, state, new MemoryCacheEntryOptions
            {
                Size = 1, SlidingExpiration = TimeSpan.FromMinutes(30),
                AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(4)
            });
            return state;
        }
    }
    public void Clear(int userId, string? conversationKey = null) => states.Remove((userId, conversationKey ?? "default"));
    public void Dispose() => states.Dispose();
    public sealed class State
    {
        public string? Specialty { get; set; }
        public string? SymptomDescription { get; set; }
        public string? LastMedicine { get; set; }
        public string? ActiveContext { get; set; }
        public bool SelectingCancellation { get; set; }
        public bool SelectingReschedule { get; set; }
        public int? RescheduleAppointmentId { get; set; }
        public bool SymptomFollowupPending { get; set; }
        public List<string> RecommendedSpecialties { get; set; } = new();
        public string? PendingField { get; set; }
        public int? DoctorId { get; set; }
        public Dictionary<int,string> Doctors { get; set; } = new();
        public Dictionary<int,string> DoctorSpecialties { get; set; } = new();
        public Dictionary<int,decimal> DoctorFees { get; set; } = new();
        public List<string> Slots { get; set; } = new();
        public Dictionary<string,List<string>> AvailableSlotsByDate { get; set; } = new();
        public string? NextAvailabilityDate { get; set; }
        public string? Date { get; set; }
        public string? Time { get; set; }
        public string? PendingAction { get; set; }
        public bool AwaitingDeliveryAddress { get; set; }
        public string? DeliveryWorkflow { get; set; }
        public string? CareStage { get; set; }
        public string? ConfirmationToken { get; set; }
        public JsonElement Parameters { get; set; }
        public List<int> LastProductIds { get; set; } = new();
        public string? WorkspaceKind { get; set; }
        public List<int> WorkspaceIds { get; set; } = new();
        public int? WorkspaceSelectedId { get; set; }
        public DateTime WorkspaceExpiresAt { get; set; }
        public int? WorkspaceRejectionId { get; set; }
        public List<int> NotificationIds { get; set; } = new();
        public DateTime NotificationExpiresAt { get; set; }
        public bool SelectingContactDraft { get; set; }
        public string? WorkspaceRejectionAction { get; set; }
        public int? SelectedProductId { get; set; }
        public List<ContextEntity> DisplayedEntities { get; set; } = new();
        public DateTime ExpiresAt { get; set; }
    }
    public sealed record ContextEntity(string Kind, int Id, string Name);
}
