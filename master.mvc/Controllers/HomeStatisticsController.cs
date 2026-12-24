using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

[ApiController, AllowAnonymous, Route("api/home/statistics")]
public sealed class HomeStatisticsController(CarePlusDbContext db) : ControllerBase
{
    [HttpGet]
    [ResponseCache(Duration = 120, Location = ResponseCacheLocation.Any)]
    public async Task<IActionResult> Get(CancellationToken token)
    {
        var doctors = await db.Set<DoctorProfile>().CountAsync(d => d.IsAvailable &&
            db.Users.Any(u => u.UserId == d.UserID && u.IsActive), token);
        var nurses = await db.Set<NurseProfile>().CountAsync(n => n.IsAvailable &&
            db.Users.Any(u => u.UserId == n.UserID && u.IsActive), token);
        var pharmacies = await db.Set<Pharmacy>().CountAsync(p => p.IsActive &&
            db.Users.Any(u => u.UserId == p.UserID && u.IsActive), token);
        var appointments = await db.Set<Appointment>().CountAsync(a => a.Status == "Completed", token);
        return Ok(new { doctors, nurses, pharmacies, appointments });
    }
}
