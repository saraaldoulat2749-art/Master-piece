using System.Data;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class AIHistoryService(CarePlusDbContext db)
{
    // UI control messages carry internal identifiers or private form fields.
    private static bool IsControlMessage(string text) => Regex.IsMatch(text.Trim(),
        @"^(?:widget:|slot\s+\d{4}-|doctor\s+\d+$|nurse\s+\d+$|name:|address:)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public async Task<int> CreateAsync(int userId, IReadOnlyList<AIConversationMemory.Turn> turns, CancellationToken token)
    {
        var now = DateTime.UtcNow;
        var conversation = new AIConversation { UserID = userId, CreatedAt = now, LastMessageAt = now };
        await using var tx = await db.Database.BeginTransactionAsync(token);
        db.Add(conversation);
        await db.SaveChangesAsync(token);
        var skipReply = false;
        foreach (var turn in turns.Where(t => t.Role is "user" or "assistant"))
        {
            if (turn.Role == "user") skipReply = IsControlMessage(turn.Content);
            if (skipReply) continue;
            db.Add(new AIMessage { ConversationID = conversation.ConversationID, SenderRole = turn.Role,
                MessageText = turn.Content[..Math.Min(turn.Content.Length, 4000)], SentAt = now });
        }
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return conversation.ConversationID;
    }
    public Task<bool> OwnsAsync(int userId, int id, CancellationToken token) =>
        db.Set<AIConversation>().AsNoTracking().AnyAsync(c => c.UserID == userId && c.ConversationID == id, token);
    public async Task<object> ListAsync(int userId, CancellationToken token) =>
        await db.Set<AIConversation>().AsNoTracking().Where(c => c.UserID == userId)
            .OrderByDescending(c => c.LastMessageAt).Take(50)
            .Select(c => new { id = c.ConversationID, createdAt = c.CreatedAt, updatedAt = c.LastMessageAt }).ToListAsync(token);
    public async Task<List<AIConversationMemory.Turn>?> ReadAsync(int userId, int id, CancellationToken token)
    {
        if (!await OwnsAsync(userId, id, token)) return null;
        var messages = await db.Set<AIMessage>().AsNoTracking().Where(m => m.ConversationID == id)
            .OrderByDescending(m => m.MessageID).Take(100).ToListAsync(token);
        return messages.OrderBy(m => m.MessageID).Select(m => new AIConversationMemory.Turn(m.SenderRole, m.MessageText)).ToList();
    }
    public async Task SaveTurnAsync(int userId, int id, string question, string answer, CancellationToken token)
    {
        if (IsControlMessage(question)) return;
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var conversation = await db.Set<AIConversation>().FromSqlInterpolated(
            $"SELECT * FROM dbo.AIConversation WITH(UPDLOCK,HOLDLOCK) WHERE ConversationID={id} AND UserID={userId}").SingleOrDefaultAsync(token);
        if (conversation is null) throw new UnauthorizedAccessException();
        var now = DateTime.UtcNow;
        db.Add(new AIMessage { ConversationID = id, SenderRole = "user", MessageText = question[..Math.Min(question.Length, 4000)], SentAt = now });
        db.Add(new AIMessage { ConversationID = id, SenderRole = "assistant", MessageText = answer[..Math.Min(answer.Length, 4000)], SentAt = now });
        conversation.LastMessageAt = now;
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
    }
    public async Task<bool> DeleteAsync(int userId, int id, CancellationToken token)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var conversation = await db.Set<AIConversation>().FromSqlInterpolated(
            $"SELECT * FROM dbo.AIConversation WITH(UPDLOCK,HOLDLOCK) WHERE ConversationID={id} AND UserID={userId}").SingleOrDefaultAsync(token);
        if (conversation is null) return false;
        await db.Set<AIMessage>().Where(m => m.ConversationID == id).ExecuteDeleteAsync(token);
        db.Remove(conversation);
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return true;
    }
    public async Task<bool> RateAsync(int userId, Guid requestId, bool helpful, CancellationToken token)
    {
        var key = "widget-chat:" + requestId.ToString("D");
        var imageKey = "widget-image:" + requestId.ToString("D");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        await db.Users.FromSqlInterpolated($"SELECT * FROM dbo.[User] WITH(UPDLOCK,HOLDLOCK) WHERE UserID={userId}").SingleAsync(token);
        if (!await db.Set<AIUsageRequest>().AnyAsync(r => r.UserID == userId && r.Status == "Succeeded" && (r.RequestKey == key || r.RequestKey == imageKey), token)) return false;
        const string stateKey = "nabdaAIFeedback";
        var state = await db.UserStates.SingleOrDefaultAsync(s => s.UserId == userId && s.StateKey == stateKey, token);
        var ratings = state is null ? new JsonObject() : JsonNode.Parse(state.StateValue)?.AsObject() ?? new JsonObject();
        ratings[requestId.ToString("D")] = helpful;
        while (ratings.Count > 100) ratings.Remove(ratings.First().Key);
        if (state is null) db.UserStates.Add(new UserState { UserId = userId, StateKey = stateKey, StateValue = ratings.ToJsonString() });
        else state.StateValue = ratings.ToJsonString();
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return true;
    }
}
