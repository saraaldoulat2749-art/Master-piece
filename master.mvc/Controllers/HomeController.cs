using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[Route("")]
public sealed class HomeController : Controller
{
    [HttpGet]
    public IActionResult Index()
    {
        return View();
    }
}
