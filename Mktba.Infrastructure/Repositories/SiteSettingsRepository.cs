using Microsoft.EntityFrameworkCore;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Data;

namespace Mktba.Infrastructure.Repositories;

/// <summary>The one row of <see cref="SiteSettings"/> (A-08, #149).</summary>
public class SiteSettingsRepository : GenericRepository<SiteSettings>
{
    public SiteSettingsRepository(MktbaDbContext context) : base(context)
    {
    }

    public Task<SiteSettings?> GetAsync(CancellationToken cancellationToken = default)
        => _dbSet.OrderBy(settings => settings.Id).FirstOrDefaultAsync(cancellationToken);

    public Task<SiteSettings?> GetReadOnlyAsync(CancellationToken cancellationToken = default)
        => _dbSet.AsNoTracking().OrderBy(settings => settings.Id).FirstOrDefaultAsync(cancellationToken);
}
