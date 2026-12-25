# Nabda Full-Stack Healthcare Platform

Nabda is a bilingual healthcare platform for patient appointments, nursing care, pharmacy orders, and role-specific provider workflows.

## Technology

- ASP.NET Core MVC and .NET 10
- C# and Razor for server-side application logic and views
- JavaScript and CSS for interactive, responsive pages
- SQL Server with Entity Framework Core
- PayPal and AI integrations, configured per environment

## Run locally

Restore and run the MVC application from the repository root:

```sh
dotnet restore master.mvc/CarePlus.Mvc.csproj
dotnet run --project master.mvc/CarePlus.Mvc.csproj
```

Configure the SQL Server connection string and any provider credentials locally. Keep secrets and uploaded user documents out of source control.

## Project presentation

[Nabda project Documentation ](https://docs.google.com/document/d/1pHio70y1ETDmhIhGVt4yy0wIffvEN7SV/edit?usp=sharing)
[Nabda project presentation](https://docs.google.com/presentation/d/16_PuA_OmuKpKHp0FpQNShAHsddRrz97B/edit?usp=sharing&ouid=107184566332485646501&rtpof=true&sd=true)
