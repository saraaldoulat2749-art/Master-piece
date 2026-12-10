using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[Route("{**page}")]
public sealed class PageController : Controller
{
    private readonly IWebHostEnvironment _environment;

    public PageController(IWebHostEnvironment environment)
    {
        _environment = environment;
    }

    [HttpGet]
    public IActionResult Render(string? page)
    {
        if (string.IsNullOrWhiteSpace(page)
            || !page.EndsWith(".html", StringComparison.OrdinalIgnoreCase)
            || page.Contains("..", StringComparison.Ordinal))
        {
            return NotFound();
        }

        if (page.StartsWith("views/",StringComparison.OrdinalIgnoreCase)) return Redirect("/"+page[6..]+Request.QueryString);
        var section=page.Split('/')[0].ToLowerInvariant();
        var required=section switch { "admin"=>"admin", "doctor"=>"doctor", "nurse"=>"nurse", "profile"=>"user", _=>null };
        if(required is not null) {
            if(User.Identity?.IsAuthenticated!=true) return Redirect("/log%20in/login.html?returnTo="+Uri.EscapeDataString(Request.Path+Request.QueryString));
            if(!User.IsInRole(required)) return StatusCode(403);
        }
        var viewPath = page[..^5].Replace('\\', '/');
        var parts = viewPath.Split('/');
        parts[0] = parts[0].ToLowerInvariant() switch { "book" => "Appointments", "elederly" => "CareRequests", "log in" => "Auth", _ => parts[0] };
        viewPath = string.Join('/',parts);
        var sourcePath = Path.Combine(_environment.ContentRootPath, "Views", $"{viewPath}.cshtml");
        if (!System.IO.File.Exists(sourcePath))
        {
            return NotFound();
        }

        return View($"~/Views/{viewPath}.cshtml");
    }
}
