# Enforce workspace isolation in the application

Every workspace-owned operation derives scope from the authenticated user's validated active membership, and customer records belong to one workspace. This is a foundational security boundary that is expensive to retrofit; PostgreSQL row-level security may be added as defense in depth after application-level isolation is tested.