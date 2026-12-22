
import { requireApprovedUser } from "@/lib/auth";
import RecipeWorkspace from "@/components/dashboard/RecipeWorkspace";

type RecipeStudioPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function RecipeStudioPage({
  params,
}: RecipeStudioPageProps) {
  const [profile, { id }] = await Promise.all([
    requireApprovedUser(),
    params,
  ]);

  return (
    <RecipeWorkspace
      initialRecipeId={id}
      role={profile.role}
    />
  );
}
