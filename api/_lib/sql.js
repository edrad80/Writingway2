// Small SQL helper shared by the endpoints.
function placeholders(values, start = 1) {
    return values.map((_, index) => `$${start + index}`).join(', ');
}

module.exports = { placeholders };
