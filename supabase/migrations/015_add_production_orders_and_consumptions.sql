SET local check_function_bodies = off;

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "service_role";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "service_role";

REVOKE ALL ON FUNCTION "public"."is_active_admin"() FROM "service_role";

REVOKE ALL ON FUNCTION "public"."set_recipe_updated_at"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_recipe_updated_at"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."set_recipe_updated_at"() FROM "service_role";

REVOKE ALL ON FUNCTION "public"."touch_profile_updated_at"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."touch_profile_updated_at"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."touch_profile_updated_at"() FROM "service_role";

REVOKE ALL ON FUNCTION "public"."validate_recipe_item_references"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."validate_recipe_item_references"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."validate_recipe_item_references"() FROM "service_role";

REVOKE ALL ON FUNCTION "public"."validate_recipe_product_reference"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."validate_recipe_product_reference"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."validate_recipe_product_reference"() FROM "service_role";

REVOKE ALL ON TABLE "public"."inventory_current_stock" FROM "anon";

REVOKE ALL ON TABLE "public"."inventory_current_stock" FROM "authenticated";

CREATE TABLE "public"."production_order_consumptions" (
  "id"                   uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "production_order_id"  uuid                     NOT NULL,
  "raw_material_item_id" uuid                     NOT NULL,
  "quantity"             numeric(12,2)            NOT NULL,
  "unit"                 text                     NOT NULL,
  "stock_transaction_id" uuid                     NOT NULL,
  "created_at"           timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "production_order_consumptions_pkey" PRIMARY KEY (id),
  CONSTRAINT "production_order_consumptions_quantity_check" CHECK ((quantity > (0)::numeric)),
  CONSTRAINT "production_order_consumptions_stock_transaction_id_key" UNIQUE (stock_transaction_id),
  CONSTRAINT "production_order_consumptions_unique_material" UNIQUE (production_order_id, raw_material_item_id)
);

ALTER TABLE "public"."production_order_consumptions"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."production_order_items" (
  "id"                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "production_order_id" uuid                     NOT NULL,
  "product_item_id"     uuid                     NOT NULL,
  "recipe_id"           uuid                     NOT NULL,
  "quantity"            integer                  NOT NULL,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "production_order_items_pkey" PRIMARY KEY (id),
  CONSTRAINT "production_order_items_quantity_check" CHECK ((quantity > 0)),
  CONSTRAINT "production_order_items_unique_product" UNIQUE (production_order_id, product_item_id)
);

ALTER TABLE "public"."production_order_items"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."production_orders" (
  "id"                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "order_type"          text                     NOT NULL DEFAULT 'internal'::text,
  "status"              text                     NOT NULL DEFAULT 'planned'::text,
  "production_start_at" timestamp with time zone NOT NULL,
  "due_at"              timestamp with time zone NOT NULL,
  "notes"               text,
  "created_by"          uuid                     NOT NULL,
  "started_by"          uuid,
  "completed_by"        uuid,
  "cancelled_by"        uuid,
  "started_at"          timestamp with time zone,
  "completed_at"        timestamp with time zone,
  "cancelled_at"        timestamp with time zone,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "production_orders_due_check" CHECK ((due_at >= production_start_at)),
  CONSTRAINT "production_orders_notes_length" CHECK (((notes IS NULL) OR (length(notes) <= 1000))),
  CONSTRAINT "production_orders_order_type_check" CHECK ((order_type = 'internal'::text)),
  CONSTRAINT "production_orders_pkey" PRIMARY KEY (id),
  CONSTRAINT "production_orders_status_check" CHECK ((status = ANY (ARRAY['planned'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text])))
);

ALTER TABLE "public"."production_orders"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.archive_inventory_item (
  p_item_id uuid
)
  RETURNS public.items
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  v_item public.items%ROWTYPE;
BEGIN
  -- Lock barang agar konsisten dengan RPC transaksi.
  SELECT *
  INTO v_item
  FROM public.items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ITEM_NOT_FOUND';
  END IF;

  IF v_item.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'ITEM_ALREADY_ARCHIVED';
  END IF;

  UPDATE public.items
  SET
    archived_at = now(),
    updated_at = now()
  WHERE id = p_item_id
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$function$;

CREATE OR REPLACE FUNCTION public.change_user_role (
  p_target_id uuid,
  p_new_role  text
)
  RETURNS TABLE (
    id         uuid,
    full_name  text,
    role       text,
    status     text,
    updated_at timestamp with time zone
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
  v_actor_id uuid;
  v_actor_name text;
  v_target public.profiles%ROWTYPE;
  v_active_admin_count integer;
BEGIN
  v_actor_id := (SELECT auth.uid());

  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF p_new_role IS NULL
     OR p_new_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'INVALID_ROLE';
  END IF;

  IF p_target_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_TARGET';
  END IF;

  IF v_actor_id = p_target_id THEN
    RAISE EXCEPTION 'SELF_ROLE_CHANGE_FORBIDDEN';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(724103, 202611);

  SELECT p.full_name
  INTO v_actor_name
  FROM public.profiles AS p
  WHERE p.id = v_actor_id
    AND p.role = 'admin'
    AND p.status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED';
  END IF;

  SELECT p.*
  INTO v_target
  FROM public.profiles AS p
  WHERE p.id = p_target_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'USER_NOT_FOUND';
  END IF;

  IF v_target.role NOT IN ('admin', 'staff')
     OR v_target.status NOT IN ('pending', 'active', 'suspended') THEN
    RAISE EXCEPTION 'INVALID_PROFILE_STATE';
  END IF;

  IF p_new_role = 'admin'
     AND v_target.status <> 'active' THEN
    RAISE EXCEPTION 'TARGET_MUST_BE_ACTIVE';
  END IF;

  IF v_target.role = p_new_role THEN
    RETURN QUERY
    SELECT p.id, p.full_name::text, p.role::text,
           p.status::text, p.updated_at
    FROM public.profiles AS p
    WHERE p.id = p_target_id;

    RETURN;
  END IF;

  IF v_target.role = 'admin'
     AND v_target.status = 'active'
     AND p_new_role = 'staff' THEN

    SELECT count(*)::integer
    INTO v_active_admin_count
    FROM public.profiles AS p
    WHERE p.role = 'admin'
      AND p.status = 'active';

    IF v_active_admin_count <= 1 THEN
      RAISE EXCEPTION 'LAST_ACTIVE_ADMIN';
    END IF;
  END IF;

  UPDATE public.profiles AS p
  SET role = p_new_role,
      updated_at = pg_catalog.now()
  WHERE p.id = p_target_id;

  INSERT INTO public.user_role_audit_logs (
    actor_id,
    target_id,
    old_role,
    new_role,
    actor_name_snapshot,
    target_name_snapshot
  )
  VALUES (
    v_actor_id,
    p_target_id,
    v_target.role,
    p_new_role,
    v_actor_name,
    v_target.full_name
  );

  RETURN QUERY
  SELECT p.id, p.full_name::text, p.role::text,
         p.status::text, p.updated_at
  FROM public.profiles AS p
  WHERE p.id = p_target_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_inventory_item (
  p_name            text,
  p_category        text,
  p_unit            text,
  p_initial_stock   numeric,
  p_minimum_stock   numeric,
  p_idempotency_key uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  v_name text;
  v_payload jsonb;
  v_saved public.item_creation_requests%ROWTYPE;
  v_item public.items%ROWTYPE;
  v_response jsonb;
  v_claimed integer;
BEGIN
  v_name := pg_catalog.btrim(p_name);

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY';
  END IF;

  IF v_name IS NULL
     OR pg_catalog.length(v_name) < 1
     OR pg_catalog.length(v_name) > 150
     OR p_category IS NULL
     OR p_category NOT IN (
       'raw_material', 'finished_product'
     )
     OR p_unit IS NULL
     OR p_unit NOT IN (
       'kg', 'pcs', 'liter', 'gram'
     )
     OR p_initial_stock IS NULL
     OR p_initial_stock < 0
     OR p_initial_stock > 1000000000
     OR p_minimum_stock IS NULL
     OR p_minimum_stock < 0
     OR p_minimum_stock > 1000000000
  THEN
    RAISE EXCEPTION 'INVALID_ITEM_INPUT';
  END IF;

  v_payload := pg_catalog.jsonb_build_object(
    'name', v_name,
    'category', p_category,
    'unit', p_unit,
    'initial_stock', p_initial_stock,
    'minimum_stock', p_minimum_stock
  );

  INSERT INTO public.item_creation_requests (
    idempotency_key,
    request_payload
  )
  VALUES (
    p_idempotency_key,
    v_payload
  )
  ON CONFLICT (idempotency_key) DO NOTHING;

  GET DIAGNOSTICS v_claimed = ROW_COUNT;

  IF v_claimed = 0 THEN
    SELECT *
    INTO v_saved
    FROM public.item_creation_requests
    WHERE idempotency_key = p_idempotency_key;

    IF NOT FOUND
       OR v_saved.response_payload IS NULL
    THEN
      RAISE EXCEPTION 'IDEMPOTENCY_RETRY_REQUIRED';
    END IF;

    IF v_saved.request_payload
       IS DISTINCT FROM v_payload
    THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_CONFLICT';
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'item', v_saved.response_payload,
      'replayed', true
    );
  END IF;

  INSERT INTO public.items (
    name,
    category,
    unit,
    initial_stock,
    minimum_stock
  )
  VALUES (
    v_name,
    p_category,
    p_unit,
    p_initial_stock,
    p_minimum_stock
  )
  RETURNING * INTO v_item;

  v_response := pg_catalog.jsonb_build_object(
    'id', v_item.id,
    'name', v_item.name,
    'category', v_item.category,
    'unit', v_item.unit,
    'initial_stock', v_item.initial_stock,
    'minimum_stock', v_item.minimum_stock
  );

  UPDATE public.item_creation_requests
  SET response_payload = v_response
  WHERE idempotency_key = p_idempotency_key;

  RETURN pg_catalog.jsonb_build_object(
    'item', v_response,
    'replayed', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_production_order (
  p_created_by          uuid,
  p_production_start_at timestamp with time zone,
  p_due_at              timestamp with time zone,
  p_notes               text,
  p_items               jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
    v_order_id uuid;
    v_item_count integer;
    v_distinct_count integer;
BEGIN
    -- Validasi input utama
    IF p_created_by IS NULL THEN
        RAISE EXCEPTION 'CREATED_BY_REQUIRED';
    END IF;

    IF p_production_start_at IS NULL OR p_due_at IS NULL THEN
        RAISE EXCEPTION 'SCHEDULE_REQUIRED';
    END IF;

    IF p_due_at < p_production_start_at THEN
        RAISE EXCEPTION 'INVALID_SCHEDULE';
    END IF;

    IF p_notes IS NOT NULL AND length(p_notes) > 1000 THEN
        RAISE EXCEPTION 'NOTES_TOO_LONG';
    END IF;

    -- Validasi daftar produk
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'INVALID_ORDER_ITEMS';
    END IF;

    v_item_count := jsonb_array_length(p_items);

    IF v_item_count < 1 THEN
        RAISE EXCEPTION 'ORDER_ITEMS_REQUIRED';
    END IF;

    SELECT count(DISTINCT x.product_item_id)
    INTO v_distinct_count
    FROM jsonb_to_recordset(p_items) AS x(
        product_item_id uuid,
        recipe_id uuid,
        quantity integer
    );

    IF v_distinct_count <> v_item_count THEN
        RAISE EXCEPTION 'DUPLICATE_PRODUCT';
    END IF;

    -- Pastikan produk dan resep valid serta saling terhubung
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_items) AS x(
            product_item_id uuid,
            recipe_id uuid,
            quantity integer
        )
        LEFT JOIN public.items product
            ON product.id = x.product_item_id
        LEFT JOIN public.recipes recipe
            ON recipe.id = x.recipe_id
        WHERE
            x.product_item_id IS NULL
            OR x.recipe_id IS NULL
            OR x.quantity IS NULL
            OR x.quantity <= 0
            OR product.id IS NULL
            OR product.category <> 'finished_product'
            OR product.archived_at IS NOT NULL
            OR recipe.id IS NULL
            OR recipe.product_item_id <> product.id
            OR recipe.is_active IS NOT TRUE
    ) THEN
        RAISE EXCEPTION 'INVALID_PRODUCT_OR_RECIPE';
    END IF;

    -- Buat order utama
    INSERT INTO public.production_orders (
        order_type,
        status,
        production_start_at,
        due_at,
        notes,
        created_by
    )
    VALUES (
        'internal',
        'planned',
        p_production_start_at,
        p_due_at,
        NULLIF(btrim(p_notes), ''),
        p_created_by
    )
    RETURNING id INTO v_order_id;

    -- Simpan produk yang akan diproduksi
    INSERT INTO public.production_order_items (
        production_order_id,
        product_item_id,
        recipe_id,
        quantity
    )
    SELECT
        v_order_id,
        x.product_item_id,
        x.recipe_id,
        x.quantity
    FROM jsonb_to_recordset(p_items) AS x(
        product_item_id uuid,
        recipe_id uuid,
        quantity integer
    );

    RETURN jsonb_build_object(
        'success', true,
        'order_id', v_order_id,
        'status', 'planned',
        'item_count', v_item_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."create_production_order"(uuid, timestamp WITH time zone, timestamp WITH time zone, text, jsonb) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
BEGIN
  INSERT INTO public.profiles (
    id,
    full_name,
    role,
    status
  )
  VALUES (
    NEW.id,
    LEFT(
      COALESCE(
        NEW.raw_user_meta_data ->> 'full_name',
        ''
      ),
      100
    ),
    'staff',
    'pending'
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.restore_inventory_item (
  p_item_id uuid
)
  RETURNS public.items
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  v_item public.items%ROWTYPE;
BEGIN
  -- Lock item row to coordinate with stock transactions
  -- and archive/update operations.
  SELECT *
  INTO v_item
  FROM public.items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ITEM_NOT_FOUND';
  END IF;

  IF v_item.archived_at IS NULL THEN
    RAISE EXCEPTION 'ITEM_ALREADY_ACTIVE';
  END IF;

  UPDATE public.items
  SET
    archived_at = NULL,
    updated_at = now()
  WHERE id = p_item_id
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
  RETURNS event_trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.start_production_order (
  p_order_id   uuid,
  p_started_by uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
    v_order public.production_orders%ROWTYPE;
    v_item record;
    v_recipe_count integer;
    v_transaction_id uuid;
    v_consumption_count integer := 0;
    v_quantity numeric;
    v_unit text;
BEGIN
    IF p_order_id IS NULL OR p_started_by IS NULL THEN
        RAISE EXCEPTION 'INVALID_INPUT';
    END IF;

    -- Lock the order to prevent concurrent starts.
    SELECT *
    INTO v_order
    FROM public.production_orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCTION_ORDER_NOT_FOUND';
    END IF;

    -- Safe retry: do not deduct stock twice.
    IF v_order.status = 'in_progress' THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_started', true,
            'order_id', p_order_id
        );
    END IF;

    IF v_order.status <> 'planned' THEN
        RAISE EXCEPTION 'INVALID_PRODUCTION_ORDER_STATUS';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.production_order_items
        WHERE production_order_id = p_order_id
    ) THEN
        RAISE EXCEPTION 'PRODUCTION_ORDER_HAS_NO_ITEMS';
    END IF;

    -- Validate each product and its recipe.
    SELECT count(*)
    INTO v_recipe_count
    FROM public.production_order_items poi
    JOIN public.items product
        ON product.id = poi.product_item_id
    JOIN public.recipes recipe
        ON recipe.id = poi.recipe_id
       AND recipe.product_item_id = poi.product_item_id
    WHERE poi.production_order_id = p_order_id
      AND product.category = 'finished_product'
      AND product.archived_at IS NULL
      AND recipe.is_active = true
      AND recipe.yield_quantity > 0;

    IF v_recipe_count <> (
        SELECT count(*)
        FROM public.production_order_items
        WHERE production_order_id = p_order_id
    ) THEN
        RAISE EXCEPTION 'INVALID_PRODUCT_OR_RECIPE';
    END IF;

    -- Aggregate ingredient requirements across all products.
    -- Locking and processing are ordered by item ID.
    FOR v_item IN
        SELECT
            ingredient.raw_material_item_id,
            material.name AS material_name,
            material.unit AS inventory_unit,
            material.archived_at,
            SUM(
                ingredient.quantity::numeric
                * poi.quantity::numeric
                / recipe.yield_quantity::numeric
                * CASE
                    WHEN ingredient.unit = material.unit THEN 1
                    WHEN ingredient.unit = 'gram'
                         AND material.unit = 'kg' THEN 0.001
                    WHEN ingredient.unit = 'ml'
                         AND material.unit = 'liter' THEN 0.001
                    ELSE NULL
                  END
            ) AS required_quantity
        FROM public.production_order_items poi
        JOIN public.recipes recipe
            ON recipe.id = poi.recipe_id
        JOIN public.recipe_ingredients ingredient
            ON ingredient.recipe_id = recipe.id
        JOIN public.items material
            ON material.id = ingredient.raw_material_item_id
        WHERE poi.production_order_id = p_order_id
        GROUP BY
            ingredient.raw_material_item_id,
            material.name,
            material.unit,
            material.archived_at
        ORDER BY ingredient.raw_material_item_id
    LOOP
        IF v_item.archived_at IS NOT NULL THEN
            RAISE EXCEPTION 'MATERIAL_ARCHIVED:%',
                v_item.material_name;
        END IF;

        IF v_item.required_quantity IS NULL
           OR v_item.required_quantity <= 0 THEN
            RAISE EXCEPTION 'UNSUPPORTED_UNIT_CONVERSION:%',
                v_item.material_name;
        END IF;

        -- Match stock_transactions numeric(12,2) precision.
        IF v_item.required_quantity <>
           pg_catalog.round(v_item.required_quantity, 2) THEN
            RAISE EXCEPTION 'INVALID_CONSUMPTION_PRECISION:%',
                v_item.material_name;
        END IF;

        IF v_item.required_quantity > 1000000000 THEN
            RAISE EXCEPTION 'INVALID_CONSUMPTION_QUANTITY:%',
                v_item.material_name;
        END IF;

        v_quantity := v_item.required_quantity;
        v_unit := v_item.inventory_unit;

        -- Existing RPC performs stock locking, validation,
        -- idempotency checks, and inserts the usage transaction.
        v_transaction_id :=
            public.create_stock_transaction(
                v_item.raw_material_item_id,
                'usage',
                v_quantity,
                'Bulk Order production: ' || p_order_id::text,
                (
                    pg_catalog.md5(
                        p_order_id::text || ':' ||
                        v_item.raw_material_item_id::text
                    )
                )::uuid
            );

        INSERT INTO public.production_order_consumptions (
            production_order_id,
            raw_material_item_id,
            quantity,
            unit,
            stock_transaction_id
        )
        VALUES (
            p_order_id,
            v_item.raw_material_item_id,
            v_quantity,
            v_unit,
            v_transaction_id
        );

        v_consumption_count := v_consumption_count + 1;
    END LOOP;

    -- Change status only after every material is deducted.
    UPDATE public.production_orders
    SET
        status = 'in_progress',
        started_by = p_started_by,
        started_at = now(),
        updated_at = now()
    WHERE id = p_order_id;

    RETURN jsonb_build_object(
        'success', true,
        'already_started', false,
        'order_id', p_order_id,
        'consumption_count', v_consumption_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION "public"."start_production_order"(uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.update_inventory_item (
  p_item_id       uuid,
  p_name          text,
  p_category      text,
  p_unit          text,
  p_minimum_stock numeric
)
  RETURNS public.items
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  v_item public.items%ROWTYPE;
BEGIN
  -- Kunci barang selama proses update.
  SELECT *
  INTO v_item
  FROM public.items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ITEM_NOT_FOUND';
  END IF;

  IF v_item.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'ITEM_ARCHIVED';
  END IF;

  -- Validasi input di database.
  IF p_name IS NULL
     OR length(btrim(p_name)) = 0
     OR length(btrim(p_name)) > 150
     OR p_category IS NULL
     OR p_category NOT IN (
       'raw_material',
       'finished_product'
     )
     OR p_unit IS NULL
     OR p_unit NOT IN (
       'kg', 'pcs', 'liter', 'gram'
     )
     OR p_minimum_stock IS NULL
     OR p_minimum_stock < 0
     OR p_minimum_stock > 1000000000
  THEN
    RAISE EXCEPTION 'INVALID_ITEM_INPUT';
  END IF;

  -- Jika satuan berubah, pastikan belum ada transaksi.
  IF p_unit IS DISTINCT FROM v_item.unit
     AND EXISTS (
       SELECT 1
       FROM public.stock_transactions
       WHERE item_id = p_item_id
     )
  THEN
    RAISE EXCEPTION 'UNIT_CHANGE_HAS_TRANSACTIONS';
  END IF;

  UPDATE public.items
  SET
    name = btrim(p_name),
    category = p_category,
    unit = p_unit,
    minimum_stock = p_minimum_stock,
    updated_at = now()
  WHERE id = p_item_id
  RETURNING * INTO v_item;

  RETURN v_item;
END;
$function$;

ALTER TABLE "public"."production_order_consumptions"
  ADD CONSTRAINT "production_order_consumptions_raw_material_item_id_fkey" FOREIGN KEY (raw_material_item_id) REFERENCES public.items(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_order_consumptions"
  ADD CONSTRAINT "production_order_consumptions_stock_transaction_id_fkey" FOREIGN KEY (stock_transaction_id) REFERENCES public.stock_transactions(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_order_items"
  ADD CONSTRAINT "production_order_items_product_item_id_fkey" FOREIGN KEY (product_item_id) REFERENCES public.items(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_order_items"
  ADD CONSTRAINT "production_order_items_recipe_id_fkey" FOREIGN KEY (recipe_id) REFERENCES public.recipes(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_orders"
  ADD CONSTRAINT "production_orders_cancelled_by_fkey" FOREIGN KEY (cancelled_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_orders"
  ADD CONSTRAINT "production_orders_completed_by_fkey" FOREIGN KEY (completed_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_orders"
  ADD CONSTRAINT "production_orders_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_order_consumptions"
  ADD CONSTRAINT "production_order_consumptions_production_order_id_fkey" FOREIGN KEY (production_order_id) REFERENCES public.production_orders(id) ON DELETE RESTRICT;

ALTER TABLE "public"."production_order_items"
  ADD CONSTRAINT "production_order_items_production_order_id_fkey" FOREIGN KEY (production_order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;

ALTER TABLE "public"."production_orders"
  ADD CONSTRAINT "production_orders_started_by_fkey" FOREIGN KEY (started_by) REFERENCES auth.users(id) ON DELETE RESTRICT;

CREATE INDEX idx_production_consumptions_order ON public.production_order_consumptions USING btree (production_order_id);

CREATE INDEX idx_production_order_items_order ON public.production_order_items USING btree (production_order_id);

CREATE INDEX idx_production_orders_due ON public.production_orders USING btree (due_at);

CREATE INDEX idx_production_orders_start ON public.production_orders USING btree (production_start_at);

CREATE INDEX idx_production_orders_status ON public.production_orders USING btree (status);

CREATE EVENT TRIGGER "ensure_rls"
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION "public"."rls_auto_enable"();

REVOKE ALL ON FUNCTION "public"."create_production_order"(uuid, timestamp WITH time zone, timestamp WITH time zone, text, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_production_order"(uuid, timestamp WITH time zone, timestamp WITH time zone, text, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."create_production_order"(uuid, timestamp WITH time zone, timestamp WITH time zone, text, jsonb) TO "service_role";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO PUBLIC;

REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."start_production_order"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."start_production_order"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."start_production_order"(uuid, uuid) TO "service_role";

REVOKE ALL ON TABLE "public"."item_creation_requests" FROM "service_role";

GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."item_creation_requests" TO "service_role";

REVOKE ALL ON TABLE "public"."items" FROM "anon";

GRANT MAINTAIN ON TABLE "public"."items" TO "anon";

REVOKE ALL ON TABLE "public"."items" FROM "authenticated";

GRANT MAINTAIN ON TABLE "public"."items" TO "authenticated";

REVOKE ALL ON TABLE "public"."production_order_consumptions" FROM "anon";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_order_consumptions" TO "anon";

REVOKE ALL ON TABLE "public"."production_order_consumptions" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_order_consumptions" TO "authenticated";

REVOKE ALL ON TABLE "public"."production_order_consumptions" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."production_order_consumptions" TO "postgres";

REVOKE ALL ON TABLE "public"."production_order_consumptions" FROM "service_role";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_order_consumptions" TO "service_role";

REVOKE ALL ON TABLE "public"."production_order_items" FROM "anon";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_order_items" TO "anon";

REVOKE ALL ON TABLE "public"."production_order_items" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_order_items" TO "authenticated";

REVOKE ALL ON TABLE "public"."production_order_items" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."production_order_items" TO "postgres";

REVOKE ALL ON TABLE "public"."production_order_items" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."production_order_items" TO "service_role";

REVOKE ALL ON TABLE "public"."production_orders" FROM "anon";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_orders" TO "anon";

REVOKE ALL ON TABLE "public"."production_orders" FROM "authenticated";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."production_orders" TO "authenticated";

REVOKE ALL ON TABLE "public"."production_orders" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."production_orders" TO "postgres";

REVOKE ALL ON TABLE "public"."production_orders" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."production_orders" TO "service_role";

REVOKE ALL ON TABLE "public"."stock_transactions" FROM "anon";

GRANT MAINTAIN ON TABLE "public"."stock_transactions" TO "anon";

REVOKE ALL ON TABLE "public"."stock_transactions" FROM "authenticated";

GRANT MAINTAIN ON TABLE "public"."stock_transactions" TO "authenticated";

REVOKE ALL ON TABLE "public"."stock_transactions" FROM "service_role";

GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."stock_transactions" TO "service_role";

REVOKE ALL ON TABLE "public"."user_role_audit_logs" FROM "service_role";

GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE "public"."user_role_audit_logs" TO "service_role";

REVOKE ALL ON TABLE "public"."inventory_current_stock" FROM "service_role";

GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."inventory_current_stock" TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "anon";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "authenticated";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "service_role";

