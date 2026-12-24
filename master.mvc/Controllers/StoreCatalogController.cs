using CarePlus.Mvc.Data;
using Microsoft.Data.SqlClient;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.RegularExpressions;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/store")]
public sealed class StoreCatalogController(CarePlusDbContext database, ILogger<StoreCatalogController> logger,
    IWebHostEnvironment environment) : ControllerBase
{
    [HttpGet("catalog")]
    public async Task<IActionResult> Catalog(CancellationToken cancellationToken)
    {
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            var categories = await database.Categories.AsNoTracking()
                .OrderBy(category => category.CategoryName)
                .Select(category => new { id = category.CategoryId.ToString(), name = category.CategoryName })
                .ToListAsync(cancellationToken);

            var products = await database.Products.AsNoTracking()
                .Where(product => product.IsActive && !database.Products.Any(earlier =>
                    earlier.IsActive && earlier.ProductName == product.ProductName && earlier.ProductId < product.ProductId))
                .OrderByDescending(product => product.ProductId)
                .Select(product => new
                {
                    id = product.ProductId.ToString(),
                    name = product.ProductName,
                    description = product.Description ?? "Medical supply from CarePlus.",
                    category = product.CategoryId.ToString(),
                    price = product.UnitPrice,
                    quantity = product.StockQuantity,
                    inStock = product.StockQuantity > 0,
                    image = database.Set<CarePlus.Mvc.Models.ProductImage>()
                        .Where(image => image.ProductID == product.ProductId)
                        .OrderByDescending(image => image.IsPrimary)
                        .ThenBy(image => image.SortOrder)
                        .Select(image => image.ImageUrl)
                        .FirstOrDefault()
                })
                .ToListAsync(cancellationToken);

            // Match existing catalog artwork by the full product name when a database image is missing.
            string? LocalImage(string name)
            {
                var slug = Regex.Replace(name.Trim().ToLowerInvariant(), @"[^a-z0-9]+", "-").Trim('-');
                if (slug.Length is < 1 or > 150) return null;
                var path = $"images/store/products/{slug}.png";
                return environment.WebRootFileProvider.GetFileInfo(path).Exists ? "/" + path : null;
            }
            var catalogProducts = products.Select(product => new
            {
                product.id, product.name, product.description, product.category, product.price,
                product.quantity, product.inStock, product.image, fallbackImage = LocalImage(product.name)
            });
            return Ok(new { categories, products = catalogProducts });
        }
        catch (SqlException error) when (error.Errors.Cast<SqlError>().Any(sqlError =>
            sqlError.Number == 0 && string.Equals(
                sqlError.Message.Trim(), "Operation cancelled by user.", StringComparison.OrdinalIgnoreCase)))
        {
            // SqlClient reports request-abort cancellation as SqlException (often
            // Number 0), not OperationCanceledException. This is expected when the
            // browser leaves the page while the catalog query is still running. The
            // SQL provider may surface the cancel before ASP.NET marks RequestAborted.
            return StatusCode(499);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested || HttpContext.RequestAborted.IsCancellationRequested)
        {
            // Navigation or a closed tab can cancel a read while SQL is running.
            return StatusCode(499);
        }
        catch (OperationCanceledException error)
        {
            logger.LogWarning(error, "Store catalog query was cancelled before completion.");
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { ok = false });
        }
    }
}
