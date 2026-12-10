using System.Security.Claims;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/store")]
[Authorize]
public sealed class StoreOrdersController(StoreService store, CarePlusDbContext db) : ControllerBase
{
    private int UserId => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [Authorize(Roles = "user")]
    [HttpPost("orders")]
    public async Task<IActionResult> Checkout(StoreCheckoutRequest request, CancellationToken token)
        => Ok(new {ok = true, record = StoreService.OrderRecord(await store.CheckoutAsync(UserId, request, token))});

    [HttpGet("orders")]
    public async Task<IActionResult> Orders(CancellationToken token)
    {
        var rows = await db.StoreOrders.AsNoTracking().Include(o => o.Items).ThenInclude(i => i.Product)
            .Where(o => o.PatientUserId == UserId).OrderByDescending(o => o.StoreOrderId).ToListAsync(token);
        return Ok(new {ok = true, orders = rows.Select(StoreService.OrderRecord)});
    }
    [HttpGet("orders/{id:int}")]
    public async Task<IActionResult> Order(int id, CancellationToken token)
    {
        var order = await store.FindAsync(UserId, id, User.IsInRole("admin"), token);
        return order is null ? NotFound(new {ok = false, error = "Order not found."}) : Ok(new {ok = true, record = StoreService.OrderRecord(order)});
    }
    [Authorize(Roles = "user")]
    [HttpPost("orders/{id:int}/cancel")]
    public async Task<IActionResult> Cancel(int id, CancellationToken token)
        => Ok(new {ok = true, record = StoreService.OrderRecord(await store.CancelAsync(UserId, id, token))});

    [Authorize(Roles = "admin")]
    [HttpPost("products")]
    public async Task<IActionResult> Create(ProductRequest request, CancellationToken token)
        => Ok(new {ok = true, record = StoreService.ProductRecord(await store.SaveProductAsync(null, request, token))});
    [Authorize(Roles = "admin")]
    [HttpPut("products/{id:int}")]
    public async Task<IActionResult> Update(int id, ProductRequest request, CancellationToken token)
        => Ok(new {ok = true, record = StoreService.ProductRecord(await store.SaveProductAsync(id, request, token))});
    [Authorize(Roles = "admin")]
    [HttpDelete("products/{id:int}")]
    public async Task<IActionResult> Archive(int id, CancellationToken token)
    {
        var count = await db.Products.Where(p => p.ProductId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.IsActive, false), token);
        return count == 0 ? NotFound(new {ok = false, error = "Product not found."}) : Ok(new {ok = true});
    }
}
