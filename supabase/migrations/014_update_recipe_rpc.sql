
CREATE OR REPLACE FUNCTION public.update_recipe_with_ingredients(
  p_recipe_id uuid,
  p_name text,
  p_description text,
  p_yield_quantity integer,
  p_ingredients jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ingredient_count integer;
  v_invalid_count integer;
  v_source_type text;
BEGIN
  -- Validate recipe ID and required values
  IF p_recipe_id IS NULL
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

  -- Lock recipe row and prevent editing templates
  SELECT source_type
  INTO v_source_type
  FROM public.recipes
  WHERE id = p_recipe_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECIPE_NOT_FOUND';
  END IF;

  IF v_source_type <> 'custom' THEN
    RAISE EXCEPTION 'RECIPE_NOT_EDITABLE';
  END IF;

  -- Validate ingredient count
  v_ingredient_count := jsonb_array_length(p_ingredients);

  IF v_ingredient_count = 0 OR v_ingredient_count > 100 THEN
    RAISE EXCEPTION 'INVALID_RECIPE_INGREDIENT_COUNT';
  END IF;

  -- Validate ingredient JSON structure and values
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_ingredients) AS ingredient(value)
    WHERE jsonb_typeof(ingredient.value) IS DISTINCT FROM 'object'
       OR NOT (ingredient.value ? 'raw_material_item_id')
       OR NOT (ingredient.value ? 'quantity')
       OR NOT (ingredient.value ? 'unit')
       OR jsonb_typeof(ingredient.value->'raw_material_item_id')
          IS DISTINCT FROM 'string'
       OR jsonb_typeof(ingredient.value->'quantity')
          IS DISTINCT FROM 'number'
       OR jsonb_typeof(ingredient.value->'unit')
          IS DISTINCT FROM 'string'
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
         AND jsonb_typeof(ingredient.value->'notes')
             NOT IN ('string', 'null')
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

  -- Validate ingredient existence, category, and unit compatibility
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

  -- Update recipe information
  UPDATE public.recipes
  SET
    name = trim(p_name),
    description = NULLIF(trim(p_description), ''),
    yield_quantity = p_yield_quantity
  WHERE id = p_recipe_id;

  -- Replace ingredients atomically
  DELETE FROM public.recipe_ingredients
  WHERE recipe_id = p_recipe_id;

  INSERT INTO public.recipe_ingredients (
    recipe_id,
    raw_material_item_id,
    quantity,
    unit,
    notes
  )
  SELECT
    p_recipe_id,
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
    'recipe_id', p_recipe_id,
    'ingredient_count', v_ingredient_count
  );
END;
$$;

-- Restrict execution to server-side service role
REVOKE ALL ON FUNCTION public.update_recipe_with_ingredients(
  uuid, text, text, integer, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.update_recipe_with_ingredients(
  uuid, text, text, integer, jsonb
) TO service_role;
