BEGIN;

-- Optional index to accelerate cursor pagination and date-window analytics scans.
CREATE INDEX IF NOT EXISTS idx_stock_transactions_created_at_id
    ON public.stock_transactions (created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION public.complete_production_order (
    p_order_id     uuid,
    p_completed_by uuid
)
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
    AS $function$
DECLARE
    v_order        public.production_orders%ROWTYPE;
    v_item         record;
    v_output_count integer := 0;
BEGIN
    IF p_order_id IS NULL OR p_completed_by IS NULL THEN
        RAISE EXCEPTION 'INVALID_INPUT';
    END IF;

    SELECT *
    INTO v_order
    FROM public.production_orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCTION_ORDER_NOT_FOUND';
    END IF;

    IF v_order.status = 'completed' THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_completed', true,
            'order_id', p_order_id
        );
    END IF;

    IF v_order.status <> 'in_progress' THEN
        RAISE EXCEPTION 'INVALID_PRODUCTION_ORDER_STATUS';
    END IF;

    FOR v_item IN
        SELECT
            poi.product_item_id,
            poi.quantity
        FROM public.production_order_items poi
        WHERE poi.production_order_id = p_order_id
        ORDER BY poi.product_item_id
    LOOP
        PERFORM public.create_stock_transaction(
            v_item.product_item_id,
            'stock_in',
            v_item.quantity::numeric,
            'Production completed: ' || p_order_id::text,
            (
                pg_catalog.md5(
                    p_order_id::text || ':complete:' || v_item.product_item_id::text
                )
            )::uuid
        );

        v_output_count := v_output_count + 1;
    END LOOP;

    UPDATE public.production_orders
    SET
        status = 'completed',
        completed_by = p_completed_by,
        completed_at = now(),
        updated_at = now()
    WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'success', true,
        'already_completed', false,
        'order_id', p_order_id,
        'output_count', v_output_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."complete_production_order"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."complete_production_order"(uuid, uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION "public"."complete_production_order"(uuid, uuid) TO "service_role";

CREATE OR REPLACE FUNCTION public.cancel_production_order (
    p_order_id     uuid,
    p_cancelled_by uuid
)
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
    AS $function$
DECLARE
    v_order public.production_orders%ROWTYPE;
BEGIN
    IF p_order_id IS NULL OR p_cancelled_by IS NULL THEN
        RAISE EXCEPTION 'INVALID_INPUT';
    END IF;

    SELECT *
    INTO v_order
    FROM public.production_orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCTION_ORDER_NOT_FOUND';
    END IF;

    IF v_order.status = 'cancelled' THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_cancelled', true,
            'order_id', p_order_id
        );
    END IF;

    IF v_order.status <> 'planned' THEN
        RAISE EXCEPTION 'INVALID_PRODUCTION_ORDER_STATUS';
    END IF;

    UPDATE public.production_orders
    SET
        status = 'cancelled',
        cancelled_by = p_cancelled_by,
        cancelled_at = now(),
        updated_at = now()
    WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'success', true,
        'already_cancelled', false,
        'order_id', p_order_id
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."cancel_production_order"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."cancel_production_order"(uuid, uuid) TO "postgres";
GRANT EXECUTE ON FUNCTION "public"."cancel_production_order"(uuid, uuid) TO "service_role";

CREATE OR REPLACE FUNCTION public.get_inventory_analytics_summary (
    p_days integer DEFAULT 7
)
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path TO ''
    AS $function$
DECLARE
    v_today      date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    v_start_date date := ((now() AT TIME ZONE 'Asia/Jakarta')::date - (p_days - 1));
    v_start_ts   timestamptz := (v_start_date::timestamp AT TIME ZONE 'Asia/Jakarta');
    v_cutoff_ts  timestamptz := now();
    v_totals     jsonb;
    v_daily      jsonb;
    v_items      jsonb;
BEGIN
    IF p_days NOT IN (7, 30) THEN
        RAISE EXCEPTION 'INVALID_ANALYTICS_PERIOD';
    END IF;

    WITH tx AS (
        SELECT
            st.item_id,
            st.transaction_type,
            st.quantity::numeric AS quantity,
            (st.created_at AT TIME ZONE 'Asia/Jakarta')::date AS tx_date
        FROM public.stock_transactions st
        WHERE st.created_at >= v_start_ts
          AND st.created_at <= v_cutoff_ts
          AND st.transaction_type IN ('stock_in', 'stock_out', 'usage', 'waste')
    ),
    days AS (
        SELECT pg_catalog.generate_series(v_start_date, v_today, interval '1 day')::date AS d
    ),
    daily_counts AS (
        SELECT
            d.d,
            COUNT(*) FILTER (WHERE tx.transaction_type = 'stock_in')  AS stock_in,
            COUNT(*) FILTER (WHERE tx.transaction_type = 'stock_out') AS stock_out,
            COUNT(*) FILTER (WHERE tx.transaction_type = 'usage')     AS usage,
            COUNT(*) FILTER (WHERE tx.transaction_type = 'waste')     AS waste
        FROM days d
        LEFT JOIN tx ON tx.tx_date = d.d
        GROUP BY d.d
        ORDER BY d.d
    ),
    item_day_sums AS (
        SELECT
            tx.item_id,
            tx.tx_date,
            COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'stock_in'), 0)  AS stock_in,
            COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'stock_out'), 0) AS stock_out,
            COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'usage'), 0)     AS usage,
            COALESCE(SUM(tx.quantity) FILTER (WHERE tx.transaction_type = 'waste'), 0)     AS waste,
            COUNT(*) AS tx_count,
            COUNT(*) FILTER (WHERE tx.transaction_type = 'usage') AS usage_count,
            COUNT(*) FILTER (WHERE tx.transaction_type = 'waste') AS waste_count
        FROM tx
        GROUP BY tx.item_id, tx.tx_date
    ),
    item_agg AS (
        SELECT
            ids.item_id,
            COALESCE(SUM(ids.stock_in), 0)    AS total_stock_in,
            COALESCE(SUM(ids.stock_out), 0)   AS total_stock_out,
            COALESCE(SUM(ids.usage), 0)       AS total_usage,
            COALESCE(SUM(ids.waste), 0)       AS total_waste,
            COALESCE(SUM(ids.tx_count), 0)    AS transaction_count,
            COALESCE(SUM(ids.usage_count), 0) AS usage_tx_count,
            COALESCE(SUM(ids.waste_count), 0) AS waste_tx_count,
            jsonb_agg(
                jsonb_build_object(
                    'date', pg_catalog.to_char(ids.tx_date, 'YYYY-MM-DD'),
                    'stock_in', ids.stock_in,
                    'stock_out', ids.stock_out,
                    'usage', ids.usage,
                    'waste', ids.waste
                )
                ORDER BY ids.tx_date
            ) AS active_days
        FROM item_day_sums ids
        GROUP BY ids.item_id
    )
    SELECT
        jsonb_build_object(
            'stock_in',  COALESCE((SELECT SUM(stock_in) FROM daily_counts), 0),
            'stock_out', COALESCE((SELECT SUM(stock_out) FROM daily_counts), 0),
            'usage',     COALESCE((SELECT SUM(usage) FROM daily_counts), 0),
            'waste',     COALESCE((SELECT SUM(waste) FROM daily_counts), 0)
        ),
        COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'date', pg_catalog.to_char(d, 'YYYY-MM-DD'),
                        'stock_in', stock_in,
                        'stock_out', stock_out,
                        'usage', usage,
                        'waste', waste
                    )
                    ORDER BY d
                )
                FROM daily_counts
            ),
            '[]'::jsonb
        ),
        COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'item_id', item_id,
                        'transaction_count', transaction_count,
                        'usage_tx_count', usage_tx_count,
                        'waste_tx_count', waste_tx_count,
                        'totals', jsonb_build_object(
                            'stock_in', total_stock_in,
                            'stock_out', total_stock_out,
                            'usage', total_usage,
                            'waste', total_waste
                        ),
                        'active_days', active_days
                    )
                )
                FROM item_agg
            ),
            '[]'::jsonb
        )
    INTO v_totals, v_daily, v_items;

    RETURN jsonb_build_object(
        'period', p_days,
        'timezone', 'Asia/Jakarta',
        'startDate', pg_catalog.to_char(v_start_date, 'YYYY-MM-DD'),
        'endDate', pg_catalog.to_char(v_today, 'YYYY-MM-DD'),
        'totals', v_totals,
        'daily', v_daily,
        'itemBuckets', v_items
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."get_inventory_analytics_summary"(integer) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."get_inventory_analytics_summary"(integer) TO "postgres";
GRANT EXECUTE ON FUNCTION "public"."get_inventory_analytics_summary"(integer) TO "service_role";

COMMIT;
