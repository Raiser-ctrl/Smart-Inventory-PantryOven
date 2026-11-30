
CREATE OR REPLACE FUNCTION public.create_recipe_with_ingredients(
  p_product_item_id uuid,
  p_name text,
  p_description text,
  p_yield_quantity integer,
  p_created_by uuid,
  p_ingredients jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recipe_id uuid;
  v_ingredient_count integer;
  v_invalid_count integer;
BEGIN
  -- Validate required values
  IF p_product_item_id IS NULL
     OR p_created_by IS NULL
     OR p_name IS NULL
     OR length(trim(p_name)) = 0
     OR length(trim(p_name)) > 150
     OR p_yield_quantity IS NULL
     OR p_yield_quantity <= 0
     OR p_ingredients IS NULL
     OR jsonb_typeof(p_ingredients) IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'INVALID_RECIPE_INPUT';
  END IF;

  IF p_description IS NOT NULL
     AND length(p_description) > 1000
  THEN
    RAISE EXCEPTION 'INVALID_RECIPE_DESCRIPTION';
  END IF;

  v_ingredient_count := jsonb_array_length(p_ingredients);

  IF v_ingredient_count = 0 OR v_ingredient_count > 100 THEN
    RAISE EXCEPTION 'INVALID_RECIPE_INGREDIENT_COUNT';
  END IF;

  -- Validate product
  IF NOT EXISTS (
    SELECT 1
    FROM public.items
    WHERE id = p_product_item_id
      AND category = 'finished_product'
      AND unit = 'pcs'
  ) THEN
    RAISE EXCEPTION 'INVALID_RECIPE_PRODUCT';
  END IF;

  -- Validate ingredient JSON structure and values
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_ingredients) AS ingredient(value)
    WHERE jsonb_typeof(ingredient.value) IS DISTINCT FROM 'object'
       OR NOT (ingredient.value ? 'raw_material_item_id')
       OR NOT (ingredient.value ? 'quantity')
       OR NOT (ingredient.value ? 'unit')
       OR jsonb_typeof(ingredient.value->'raw_material_item_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(ingredient.value->'quantity') IS DISTINCT FROM 'number'
       OR jsonb_typeof(ingredient.value->'unit') IS DISTINCT FROM 'string'
       OR (ingredient.value->>'raw_material_item_id') !~
          '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR (ingredient.value->>'quantity') !~ '^[1-9][0-9]*$'
       OR length(ingredient.value->>'quantity') > 10
       OR (
         length(ingredient.value->>'quantity') = 10
         AND ingredient.value->>'quantity' > '2147483647'
       )
       OR ingredient.value->>'unit' NOT IN ('gram', 'ml', 'pcs')
       OR (
         ingredient.value ? 'notes'
         AND jsonb_typeof(ingredient.value->'notes') NOT IN ('string', 'null')
       )
       OR length(COALESCE(ingredient.value->>'notes', '')) > 500
  ) THEN
    RAISE EXCEPTION 'INVALID_RECIPE_INGREDIENT';
  END IF;

  -- Reject duplicate ingredient IDs
  IF (
    SELECT COUNT(*)
    FROM (
      SELECT value->>'raw_material_item_id'
      FROM jsonb_array_elements(p_ingredients)
      GROUP BY value->>'raw_material_item_id'
    ) AS unique_ingredients
  ) <> v_ingredient_count THEN
    RAISE EXCEPTION 'DUPLICATE_RECIPE_INGREDIENT';
  END IF;

  -- Validate ingredient existence and compatible units
  SELECT COUNT(*)
  INTO v_invalid_count
  FROM jsonb_to_recordset(p_ingredients) AS ingredient(
    raw_material_item_id uuid,
    quantity integer,
    unit text
  )
  LEFT JOIN public.items AS item
    ON item.id = ingredient.raw_material_item_id
  WHERE item.id IS NULL
     OR item.category <> 'raw_material'
     OR NOT (
       (ingredient.unit = 'gram' AND item.unit IN ('kg', 'gram'))
       OR (ingredient.unit = 'ml' AND item.unit = 'liter')
       OR (ingredient.unit = 'pcs' AND item.unit = 'pcs')
     );

  IF v_invalid_count > 0 THEN
    RAISE EXCEPTION 'INVALID_RECIPE_RAW_MATERIAL';
  END IF;

  -- Create recipe
  INSERT INTO public.recipes (
    product_item_id,
    name,
    description,
    source_type,
    yield_quantity,
    yield_unit,
    is_active,
    created_by
  )
  VALUES (
    p_product_item_id,
    trim(p_name),
    NULLIF(trim(p_description), ''),
    'custom',
    p_yield_quantity,
    'pcs',
    true,
    p_created_by
  )
  RETURNING id INTO v_recipe_id;

  -- Insert all ingredients atomically
  INSERT INTO public.recipe_ingredients (
    recipe_id,
    raw_material_item_id,
    quantity,
    unit,
    notes
  )
  SELECT
    v_recipe_id,
    ingredient.raw_material_item_id,
    ingredient.quantity,
    ingredient.unit,
    NULLIF(trim(ingredient.notes), '')
  FROM jsonb_to_recordset(p_ingredients) AS ingredient(
    raw_material_item_id uuid,
    quantity integer,
    unit text,
    notes text
  );

  RETURN jsonb_build_object(
    'recipe_id', v_recipe_id,
    'ingredient_count', v_ingredient_count
  );
END;
$$;

-- Restrict function execution to server-side service role
REVOKE ALL ON FUNCTION public.create_recipe_with_ingredients(
  uuid, text, text, integer, uuid, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_recipe_with_ingredients(
  uuid, text, text, integer, uuid, jsonb
) TO service_role;

-- Ensure service_role can access recipe tables
GRANT ALL PRIVILEGES
ON TABLE public.recipes, public.recipe_ingredients
TO service_role;
