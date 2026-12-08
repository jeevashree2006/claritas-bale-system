# Migrations

`schema.sql` is the baseline. Any table/column change after the first release goes here as a new file:

```
001_add_vendor_gstin.sql
002_create_payment_batches.sql
```

- Number files sequentially; never edit a file that has been pushed.
- `npm run db:migrate` applies new files once and records them in `schema_migrations`.
- Pull first, then migrate — both developers share the same database.
