export const NOT_DELETED_FILTER = {
  // Query predicate also composes safely with other top-level $or filters.
  // Missing and null legacy flags are treated as not deleted.
  isDeleted: { $ne: true },
};
