# Sources

[← README](../README.md)

The vendor page behind each statement about how a product behaves. What the project itself does needs no source: the files are the record. Products change, so read the page again before relying on
it. `scripts/docs_check.py` fails on a citation without an entry and on an entry that nobody cites.

### medallion

[Understand medallion architecture for Fabric with OneLake](https://learn.microsoft.com/fabric/onelake/onelake-medallion-lakehouse-architecture) — bronze, silver and gold.

### sql-endpoint-refresh

[Refresh SQL endpoint metadata](https://learn.microsoft.com/rest/api/fabric/sqlendpoint/items/refresh-sql-endpoint-metadata) — the call that brings the SQL analytics endpoint up to date.

### variable-library-spn

[NotebookUtils variable library utilities](https://learn.microsoft.com/fabric/data-engineering/notebookutils/notebookutils-variable-library) — reading a Variable library from a notebook, and the missing support for service principals.

### dax-udf

[DAX user-defined functions](https://learn.microsoft.com/dax/best-practices/dax-user-defined-functions) — functions stored in the model.

### calculation-groups

[Create calculation groups](https://learn.microsoft.com/power-bi/transform-model/calculation-groups) — one item that applies to any measure.

### data-types

[Data types in Power BI](https://learn.microsoft.com/power-bi/transform-model/desktop-data-types) — the precision of a decimal number.

### ols

[Object-level security](https://learn.microsoft.com/fabric/security/service-admin-object-level-security) — hiding tables and columns, and why it cannot be combined with row-level security from another role.

### mobile-format

[Optimize visual formatting for mobile](https://learn.microsoft.com/power-bi/create-reports/power-bi-create-mobile-optimized-report-format-visuals) — how the phone layout takes over the desktop format.

### k-means

[K-means clustering](https://learn.microsoft.com/azure/machine-learning/component-reference/k-means-clustering) — the method, the scaling and the starting points.

### growth-share

[What is the growth share matrix?](https://www.bcg.com/about/overview/our-history/growth-share-matrix) — the four quadrants.

### fabric-cicd-options

[Fabric CI/CD concepts and best practices](https://learn.microsoft.com/fabric/fundamentals/understand-best-practices-fabric-cicd) — the release options, among them Git on Dev with deployment pipelines.

### fabric-cicd

[Deploy Power BI projects with fabric-cicd](https://learn.microsoft.com/power-bi/developer/projects/projects-deploy-fabric-cicd) — publishing a model and its reports from files.

### claude-permissions

[Configure permissions](https://code.claude.com/docs/en/permissions) — the order in which Claude Code reads the rules: deny, ask, allow.

### claude-hooks

[Hooks reference](https://code.claude.com/docs/en/hooks) — scripts that run before a tool, and `onFailure`, which blocks the tool when the script fails.
