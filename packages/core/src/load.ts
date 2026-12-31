import { AppError, type Project, ProjectSchema, SCHEMA_VERSION } from "@realmaker/contracts";

type Data = Record<string, unknown>;
/** Transforme un projet de la version n en projet de la version n + 1. */
export type Migration = (old: Data) => Data;
/** Indexées par version de départ. */
export type Migrations = Readonly<Record<number, Migration>>;

/** Vide tant que le format n'a qu'une version. Chaque ajout exige un test sur un ancien fichier. */
const MIGRATIONS: Migrations = {};

const isData = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);

/** Emplacement et nature des erreurs, sans valeur du projet : ce message peut finir dans un journal. */
export function validationErrors(project: unknown): string | null {
  const result = ProjectSchema.safeParse(project);
  if (result.success) return null;
  return result.error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".")} : ${issue.message}`)
    .join(" ; ");
}

/** Valide des données non fiables, après migration vers la version actuelle. L'entrée n'est pas modifiée. */
export function loadProject(input: unknown, migrations: Migrations = MIGRATIONS): Project {
  const version = isData(input) ? input.schemaVersion : undefined;
  if (!isData(input) || typeof version !== "number" || !Number.isInteger(version))
    throw new AppError("INVALID_PROJECT", "Version de format absente ou illisible");
  if (version > SCHEMA_VERSION)
    throw new AppError("PROJECT_TOO_RECENT", `Format ${version}, maximum pris en charge : ${SCHEMA_VERSION}`);

  let data = input;
  for (let from = version; from < SCHEMA_VERSION; from++) {
    const migrate = Object.hasOwn(migrations, from) ? migrations[from] : undefined;
    if (!migrate) throw new AppError("INVALID_PROJECT", `Aucune migration depuis le format ${from}`);
    try {
      data = { ...migrate(structuredClone(data)), schemaVersion: from + 1 };
    } catch {
      // Cause volontairement omise : elle pourrait citer le contenu du projet.
      throw new AppError("INVALID_PROJECT", `Échec de la migration depuis le format ${from}`);
    }
  }

  const result = ProjectSchema.safeParse(data);
  if (!result.success) throw new AppError("INVALID_PROJECT", validationErrors(data) ?? "Projet invalide");
  return result.data;
}

export function parseProject(json: string, migrations?: Migrations): Project {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    // L'erreur d'origine cite un extrait du fichier : elle ne doit pas atteindre un journal.
    throw new AppError("INVALID_PROJECT", "Le fichier n'est pas du JSON valide");
  }
  return loadProject(data, migrations);
}

/** Refuse d'écrire un projet qui ne pourrait pas être relu. */
export function serializeProject(project: Project): string {
  const errors = validationErrors(project);
  if (errors) throw new AppError("INVALID_PROJECT", errors);
  return JSON.stringify(project);
}
