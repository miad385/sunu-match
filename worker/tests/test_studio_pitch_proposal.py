"""Garde-fous des propositions du terrain et du repli indicatif."""
import cv2
import numpy as np

from eav.calibration import VenueMap, full_pitch_polygon, marking_segments
from eav.studio.match import validate_configuration
from eav.studio.pitch_proposal import inspect_markings


def painted_pitch(venue):
    """Transforme un terrain peint en image de synthèse, avec de vrais coins connus."""
    frame = np.full((560, 900, 3), (38, 111, 45), np.uint8)
    outline = np.float32(full_pitch_polygon(venue.width_m, venue.length_m))
    corners = np.float32([(152, 97), (116, 476), (782, 476), (745, 97)])
    project = cv2.getPerspectiveTransform(outline, corners)
    for line in marking_segments(venue):
        pixels = cv2.perspectiveTransform(np.float32(line).reshape(1, 2, 2), project)
        a, b = np.rint(pixels[0]).astype(int)
        cv2.line(frame, tuple(a), tuple(b), (239, 241, 241), 5)
    return frame, corners


def test_detecte_le_contour_si_les_marques_interieures_correspondent():
    venue = VenueMap(length_m=105, width_m=68)
    frame, corners = painted_pitch(venue)
    result = inspect_markings(frame, venue)
    assert len(result["corners"]) == 4
    assert result["confidence"] >= .65
    distance = np.linalg.norm(np.array(result["corners"])[:, None] - corners, axis=2)
    assert np.all(distance.min(axis=1) < 15)


def test_plan_recadre_restitue_les_lignes_visibles_sans_inventer_de_coins():
    venue = VenueMap(length_m=105, width_m=68)
    frame, _ = painted_pitch(venue)
    result = inspect_markings(frame[:, 230:680], venue)
    assert len(result["segments"]) >= 2
    assert result["corners"] == []


def test_plan_legerement_rogne_propose_quatre_coins():
    """Si les quatre bords sont visibles mais deux pointes sortent légèrement du cadre,
    la proposition reconstruit le rectangle complet sans bloquer."""
    venue = VenueMap(length_m=105, width_m=68)
    frame, corners = painted_pitch(venue)
    cropped = frame[:, 135:765]
    result = inspect_markings(cropped, venue)
    assert len(result["corners"]) == 4
    assert result["confidence"] >= .55
    expected = corners - np.float32([135, 0])
    distance = np.linalg.norm(np.array(result["corners"])[:, None] - expected, axis=2)
    assert np.all(distance.min(axis=1) < 20)


def test_configuration_indicative_n_exige_pas_de_correspondances():
    venue = {"length_m": 105, "width_m": 68, "pitch_polygon_m": full_pitch_polygon(68, 105)}
    body = {"venue": venue, "capture_profile": "broadcast", "calibration_mode": "indicative"}
    assert validate_configuration(body, 35000) == []
