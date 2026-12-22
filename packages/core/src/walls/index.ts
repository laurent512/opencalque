/*
 * Walls (ARCHITECTURE §4, "Walls"). A wall is its line and a thickness; everything else about it is
 * worked out from where it is: its corners, its doors and windows, the rooms it bounds.
 *
 *   course    the line a wall follows, straight or curved, and what is measured along and across it
 *   spatial   the indexes of wall ends and walls, made once for each state of the drawing
 *   openings  doors and windows: which wall each is in, and putting one on a wall
 *   joints    corners: how the faces of walls that meet are brought together, and the corner as a place
 *   outline   what a wall draws: its pieces, the lines across its ends, which lines are shown
 *   seams     the lines between walls of different materials, drawn over the walls
 *   edit      changes that keep the plan in one piece: following a move, thickness, splitting, extending
 *   mount     what is fixed on a wall's face (sockets, switches): which face, putting one there
 *   follow    doors and windows, and what is fixed on faces, put back on the wall an edit changed
 */
export { bulgeThrough, courseOf, distToWall, isRailing, railingStyle, wallArc, wallContains, wallLength, wallMiddle, wallParallel, wallPoints, wallSides, wallSpot, type Course, type RailingStyle, type WallArc } from './course'
export { autoJoinCuts, connectedWalls, cornerJoin, cornerJoinOps, looseEndOps, moveCornerOps, NEAR_JOIN, wallEndState, wallEndsAt, wallEndsOf, type NearEnd, type WallEnd, type WallJoin } from './joints'
export { hostWall, openingMeasured, openingSpan, snapOpeningToWall, wallOpenings } from './openings'
export { bentOpening, bendPoint, openingBend, type Bend } from './bend'
export { wallsIn } from './spatial'
export { mountFollowOps, openingFollowOps } from './follow'
export { endIsFace, faceFrame, faceStretch, fixedOnWall, isEndFace, heightAboveFloor, heightInPlace, heightOf, mountAt, planWallHeight, mountedOn, mountOf, moveAgainstWall, placeAgainstWall, placeBeside, propsInPlace, slabArrivedAt, snapMountToWall, wallMounted, type AgainstWall, type MountFace, type Mounting, type Refused } from './mount'
export { endLineOps, endLineShown, endLineUsual, readWallAndNear, wallBandPolygons, wallEdgeLines, wallOutline, wallOutlineRuns, wallParts, wallPolygons, wallSeams, withEdge, type WallPiece, type WallParts } from './outline'
export type { Stop } from './joints'
export { materialSeams } from './seams'
export { GLASS_RAILING_FILL, glassAcross, glassHeights, MOST_RAILING_BARS, postsHeights, RAILING_BAR, RAILING_BAR_GAP, RAILING_BASE_GAP, RAILING_BASE_RAIL, RAILING_GLASS, RAILING_GLASS_GAP, RAILING_HANDRAIL, RAILING_METAL, RAILING_POST, RAILING_POST_GAP, railingBarSpots, railingCornerPost, railingPostSpots, railingPostSquare, railingStrip } from './railing'
export { extendWallOps, flipWallOps, splitWallOps, trimWallOps, wallEndFollowOps, wallFollowOps, wallJustifyOps, wallThicknessOps } from './edit'
