using CarePlus.Mvc.Controllers;
using CarePlus.Mvc.Data;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

internal static class StoreCatalogChecks
{
    public static async Task RunAsync()
    {
        // The canceled token is checked before opening any database connection.
        var options = new DbContextOptionsBuilder<CarePlusDbContext>()
            .UseSqlServer("Server=127.0.0.1;Database=CarePlusSystemDB_Test;Integrated Security=True;Connect Timeout=1")
            .Options;
        await using var db = new CarePlusDbContext(options);
        // Cancellation is checked before the environment is accessed.
        var controller = new StoreCatalogController(db, NullLogger<StoreCatalogController>.Instance, null!)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
        var result = await controller.Catalog(new CancellationToken(canceled: true));
        if (result is not StatusCodeResult { StatusCode: 499 })
            throw new Exception("Canceled catalog request should return 499.");
    }
}
