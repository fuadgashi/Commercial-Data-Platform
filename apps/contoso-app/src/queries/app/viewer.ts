/**
 * The signed-in viewer: the role of the model on the viewer's rows of the security table
 * (`User Privilege`) and the language of the labels (`User Culture`). The app reads no other
 * query until `User Privilege` names a role the app serves.
 */
export const query = `EVALUATE
ROW(
    "privilege", [User Privilege],
    "culture", [User Culture]
)`;

export interface Viewer {
    privilege: string | null;
    culture: string;
}
