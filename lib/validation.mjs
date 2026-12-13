export class InputError extends Error {}

export const requiredText = (data, name, max) => {
  const text = typeof data[name] === "string" ? data[name].trim() : "";
  if (!text) throw new InputError("Please enter " + name + ".");
  if (max !== undefined && text.length > max) throw new InputError(name + " must be " + max + " characters or fewer.");
  return text;
};

export const optionalText = (data, name, max) => {
  const text = typeof data[name] === "string" ? data[name].trim() : "";
  if (max !== undefined && text.length > max) throw new InputError(name + " must be " + max + " characters or fewer.");
  return text;
};

// The signed-in person's role does not allow this action.
export class ForbiddenError extends Error {}
