from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_refresh_token,
    hash_password,
    verify_password,
)


def test_password_hashing_and_verification() -> None:
    hashed = hash_password("StrongPass123!")
    assert hashed.startswith("pbkdf2_sha256$")
    assert verify_password("StrongPass123!", hashed) is True
    assert verify_password("WrongPass123!", hashed) is False
    assert verify_password("StrongPass123!", "invalid-format") is False


def test_jwt_access_and_refresh_tokens() -> None:
    access = create_access_token("USR-1", "hr")
    refresh = create_refresh_token("USR-1", "hr")

    access_payload = decode_access_token(access)
    assert access_payload is not None
    assert access_payload["sub"] == "USR-1"
    assert access_payload["role"] == "hr"
    assert decode_refresh_token(access) is None

    refresh_payload = decode_refresh_token(refresh)
    assert refresh_payload is not None
    assert refresh_payload["sub"] == "USR-1"
    assert decode_access_token(refresh) is None
