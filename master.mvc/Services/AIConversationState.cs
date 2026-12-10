using System.Collections.Concurrent;
using System.Text.Json;

namespace CarePlus.Mvc.Services;

public sealed class AIConversationState
{
    private readonly ConcurrentDictionary<(int UserId, string ConversationKey), State> states = new();
    public State Get(int userId, string? conversationKey = null) => states.GetOrAdd((userId, conversationKey ?? "default"), _ => new());
    public void Clear(int userId, string? conversationKey = null) => states.TryRemove((userId, conversationKey ?? "default"), out _);
    public sealed class State
    {
        public string? Specialty { get; set; }
        public string? SymptomDescription { get; set; }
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
        public int? SelectedProductId { get; set; }
        public List<ContextEntity> DisplayedEntities { get; set; } = new();
        public DateTime ExpiresAt { get; set; }
    }
    public sealed record ContextEntity(string Kind, int Id, string Name);
}
