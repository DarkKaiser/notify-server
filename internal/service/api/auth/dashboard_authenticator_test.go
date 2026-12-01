package auth

import (
	"testing"

	"github.com/darkkaiser/notify-server/internal/config"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

func TestDashboardAuthenticator_PlainPassword(t *testing.T) {
	a := NewDashboardAuthenticator(config.DashboardConfig{
		Username: "admin",
		Password: "my-strong-password",
	})

	require.True(t, a.IsConfigured())

	user, err := a.Authenticate("admin", "my-strong-password")
	require.NoError(t, err)
	assert.Equal(t, "admin", user)
	assert.True(t, a.IsValidUsername("admin"))
	assert.False(t, a.IsValidUsername("other"))

	_, err = a.Authenticate("admin", "wrong-password")
	assert.ErrorIs(t, err, ErrInvalidDashboardCredentials)

	_, err = a.Authenticate("other", "my-strong-password")
	assert.ErrorIs(t, err, ErrInvalidDashboardCredentials)
}

func TestDashboardAuthenticator_BcryptPassword(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("bcrypt-secret-pw"), bcrypt.MinCost)
	require.NoError(t, err)

	a := NewDashboardAuthenticator(config.DashboardConfig{
		Username: "darkkaiser",
		Password: string(hash),
	})

	require.True(t, a.IsConfigured())

	user, err := a.Authenticate("darkkaiser", "bcrypt-secret-pw")
	require.NoError(t, err)
	assert.Equal(t, "darkkaiser", user)

	_, err = a.Authenticate("darkkaiser", "wrong-pw")
	assert.ErrorIs(t, err, ErrInvalidDashboardCredentials)
}

func TestDashboardAuthenticator_NotConfigured(t *testing.T) {
	a := NewDashboardAuthenticator(config.DashboardConfig{})
	assert.False(t, a.IsConfigured())
	assert.False(t, a.IsValidUsername("admin"))

	_, err := a.Authenticate("admin", "pw")
	assert.ErrorIs(t, err, ErrDashboardNotConfigured)
}
