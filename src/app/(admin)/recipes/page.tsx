import { requireApprovedUser } from "@/lib/auth";
import RecipeWorkspace from "@/components/dashboard/RecipeWorkspace";

export default async function RecipesIndexPage() {
  const profile = await requireApprovedUser();

  return (
    <RecipeWorkspace
      initialRecipeId=""
      role={profile.role}
    />
  );
}
