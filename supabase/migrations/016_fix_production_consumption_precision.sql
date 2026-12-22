
BEGIN;

-- 1. Drop view yang bergantung pada stock_transactions.quantity.
-- Tidak menggunakan CASCADE.
DROP VIEW public.inventory_current_stock;


-- 2. Perluas precision quantity menjadi 4 angka desimal.
ALTER TABLE public.stock_transactions
    ALTER COLUMN quantity
    TYPE numeric(14,4)
    USING quantity::numeric(14,4);

ALTER TABLE public.production_order_consumptions
    ALTER COLUMN quantity
    TYPE numeric(14,4)
    USING quantity::numeric(14,4);


-- 3. Update create_stock_transaction.
-- Hanya mengganti validasi precision, bagian function lainnya tetap.
DO $migration$
DECLARE
    v_function_oid oid;
    v_definition text;
    v_updated_definition text;
BEGIN
    v_function_oid := pg_catalog.to_regprocedure(
        'public.create_stock_transaction(uuid,character varying,numeric,text,uuid)'
    );

    IF v_function_oid IS NULL THEN
        RAISE EXCEPTION
            'FUNCTION_NOT_FOUND: create_stock_transaction';
    END IF;

    v_definition := pg_catalog.pg_get_functiondef(v_function_oid);

    v_updated_definition := pg_catalog.replace(
        v_definition,
        'pg_catalog.round(p_quantity, 2)',
        'pg_catalog.round(p_quantity, 4)'
    );

    IF v_updated_definition = v_definition
       AND pg_catalog.strpos(
           v_definition,
           'pg_catalog.round(p_quantity, 4)'
       ) = 0
    THEN
        RAISE EXCEPTION
            'PRECISION_VALIDATION_NOT_FOUND: create_stock_transaction';
    END IF;

    EXECUTE v_updated_definition;
END;
$migration$;


-- 4. Update start_production_order.
DO $migration$
DECLARE
    v_function_oid oid;
    v_definition text;
    v_updated_definition text;
BEGIN
    v_function_oid := pg_catalog.to_regprocedure(
        'public.start_production_order(uuid,uuid)'
    );

    IF v_function_oid IS NULL THEN
        RAISE EXCEPTION
            'FUNCTION_NOT_FOUND: start_production_order';
    END IF;

    v_definition := pg_catalog.pg_get_functiondef(v_function_oid);

    v_updated_definition := pg_catalog.replace(
        v_definition,
        'pg_catalog.round(v_item.required_quantity, 2)',
        'pg_catalog.round(v_item.required_quantity, 4)'
    );

    -- Update comment precision agar sesuai dengan schema baru.
    v_updated_definition := pg_catalog.replace(
        v_updated_definition,
        'Match stock_transactions numeric(12,2) precision.',
        'Match stock_transactions numeric(14,4) precision.'
    );

    IF v_updated_definition = v_definition
       AND pg_catalog.strpos(
           v_definition,
           'pg_catalog.round(v_item.required_quantity, 4)'
       ) = 0
    THEN
        RAISE EXCEPTION
            'PRECISION_VALIDATION_NOT_FOUND: start_production_order';
    END IF;

    EXECUTE v_updated_definition;
END;
$migration$;


-- 5. Recreate inventory_current_stock.
-- Pertahankan security_invoker=true.
CREATE VIEW public.inventory_current_stock
WITH (security_invoker = true)
AS
SELECT
    i.id,
    i.name,
    i.category,
    i.unit,
    i.initial_stock,
    i.minimum_stock,
    i.initial_stock
        + COALESCE(
            SUM(
                CASE
                    WHEN st.transaction_type::text = 'stock_in'::text
                    THEN st.quantity

                    WHEN st.transaction_type::text = ANY (
                        ARRAY[
                            'stock_out'::character varying,
                            'usage'::character varying,
                            'waste'::character varying
                        ]::text[]
                    )
                    THEN -st.quantity

                    ELSE 0::numeric
                END
            ),
            0::numeric
        ) AS current_stock,
    i.created_at,
    i.updated_at,
    i.archived_at
FROM public.items i
LEFT JOIN public.stock_transactions st
    ON st.item_id = i.id
GROUP BY
    i.id,
    i.name,
    i.category,
    i.unit,
    i.initial_stock,
    i.minimum_stock,
    i.created_at,
    i.updated_at,
    i.archived_at;


-- 6. Restore view owner.
ALTER VIEW public.inventory_current_stock
    OWNER TO postgres;


-- 7. Restore privileges previously granted to service_role.
GRANT SELECT, REFERENCES, TRIGGER, TRUNCATE
ON TABLE public.inventory_current_stock
TO service_role;

COMMIT;
