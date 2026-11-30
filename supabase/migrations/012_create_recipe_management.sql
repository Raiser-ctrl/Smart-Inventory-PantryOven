BEGIN;
CREATE TABLE IF NOT EXISTS public.recipes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    product_item_id UUID NOT NULL UNIQUE
        REFERENCES public.items(id) ON DELETE RESTRICT,

    name VARCHAR(150) NOT NULL,
    description TEXT,

    source_type VARCHAR(20) NOT NULL DEFAULT 'custom'
        CHECK (source_type IN ('template', 'custom')),

    yield_quantity INTEGER NOT NULL DEFAULT 1
        CHECK (yield_quantity > 0),

    yield_unit VARCHAR(10) NOT NULL DEFAULT 'pcs'
        CHECK (yield_unit = 'pcs'),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_by UUID
        REFERENCES auth.users(id) ON DELETE SET NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recipes_product_item_id
    ON public.recipes(product_item_id);

CREATE INDEX IF NOT EXISTS idx_recipes_active
    ON public.recipes(is_active);

CREATE TABLE IF NOT EXISTS public.recipe_ingredients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    recipe_id UUID NOT NULL
        REFERENCES public.recipes(id) ON DELETE CASCADE,

    raw_material_item_id UUID NOT NULL
        REFERENCES public.items(id) ON DELETE RESTRICT,

    quantity INTEGER NOT NULL
        CHECK (quantity > 0),

    unit VARCHAR(10) NOT NULL
        CHECK (unit IN ('gram', 'ml', 'pcs')),

    notes VARCHAR(250),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT recipe_ingredients_unique_item
        UNIQUE (recipe_id, raw_material_item_id)
);

CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe_id
    ON public.recipe_ingredients(recipe_id);

CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_raw_material_id
    ON public.recipe_ingredients(raw_material_item_id);

CREATE OR REPLACE FUNCTION public.validate_recipe_item_references()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    item_category TEXT;
    item_unit TEXT;
BEGIN
    SELECT category, unit
    INTO item_category, item_unit
    FROM public.items
    WHERE id = NEW.raw_material_item_id;

    IF NOT FOUND OR item_category <> 'raw_material' THEN
        RAISE EXCEPTION
            'Recipe ingredient must reference a raw_material item.';
    END IF;

    IF NEW.unit = 'gram'
       AND item_unit NOT IN ('kg', 'gram') THEN

        RAISE EXCEPTION
            'Gram ingredient must use kg or gram inventory unit.';

    ELSIF NEW.unit = 'ml'
       AND item_unit <> 'liter' THEN

        RAISE EXCEPTION
            'Ml ingredient must use liter inventory unit.';

    ELSIF NEW.unit = 'pcs'
       AND item_unit <> 'pcs' THEN

        RAISE EXCEPTION
            'Pcs ingredient must use pcs inventory unit.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_recipe_item_references
    ON public.recipe_ingredients;

CREATE TRIGGER trg_validate_recipe_item_references
BEFORE INSERT OR UPDATE OF raw_material_item_id, unit
ON public.recipe_ingredients
FOR EACH ROW
EXECUTE FUNCTION public.validate_recipe_item_references();


CREATE OR REPLACE FUNCTION public.validate_recipe_product_reference()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    item_category TEXT;
    item_unit TEXT;
BEGIN
    SELECT category, unit
    INTO item_category, item_unit
    FROM public.items
    WHERE id = NEW.product_item_id;

    IF NOT FOUND OR item_category <> 'finished_product' THEN
        RAISE EXCEPTION
            'Recipe product must reference a finished_product item.';
    END IF;

    IF item_unit <> 'pcs' THEN
        RAISE EXCEPTION
            'Recipe product must use pcs as its inventory unit.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_recipe_product_reference
    ON public.recipes;

CREATE TRIGGER trg_validate_recipe_product_reference
BEFORE INSERT OR UPDATE OF product_item_id
ON public.recipes
FOR EACH ROW
EXECUTE FUNCTION public.validate_recipe_product_reference();

CREATE OR REPLACE FUNCTION public.set_recipe_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recipes_updated_at
    ON public.recipes;

CREATE TRIGGER trg_recipes_updated_at
BEFORE UPDATE ON public.recipes
FOR EACH ROW
EXECUTE FUNCTION public.set_recipe_updated_at();

DROP TRIGGER IF EXISTS trg_recipe_ingredients_updated_at
    ON public.recipe_ingredients;

CREATE TRIGGER trg_recipe_ingredients_updated_at
BEFORE UPDATE ON public.recipe_ingredients
FOR EACH ROW
EXECUTE FUNCTION public.set_recipe_updated_at();

ALTER TABLE public.recipes
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.recipe_ingredients
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.recipes,
    public.recipe_ingredients
FROM PUBLIC, anon, authenticated;

COMMIT;