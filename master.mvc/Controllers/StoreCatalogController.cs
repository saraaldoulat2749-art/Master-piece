using CarePlus.Mvc.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/store")]
public sealed class StoreCatalogController(CarePlusDbContext database) : ControllerBase
{
    [HttpGet("catalog")]
    public async Task<IActionResult> Catalog(CancellationToken cancellationToken)
    {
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

        return Ok(new { categories, products });
    }
}
