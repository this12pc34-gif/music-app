package com.livemusicmoment.app.ui

import android.content.Context
import android.view.LayoutInflater
import android.view.View
import android.widget.Toast
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.livemusicmoment.app.R
import com.livemusicmoment.app.data.MusicRepository
import com.livemusicmoment.app.databinding.DialogAuthBinding
import com.livemusicmoment.app.databinding.DialogLyricsBinding
import com.livemusicmoment.app.model.Song
import com.livemusicmoment.app.model.User

object AuthDialog {
    fun show(context: Context, repo: MusicRepository, onAuthenticated: (User) -> Unit) {
        val binding = DialogAuthBinding.inflate(LayoutInflater.from(context))
        var isRegisterMode = false

        val dialog = MaterialAlertDialogBuilder(context)
            .setView(binding.root)
            .setNegativeButton("Close", null)
            .create()

        binding.authModeToggle.addOnButtonCheckedListener { _, checkedId, isChecked ->
            if (!isChecked) return@addOnButtonCheckedListener
            isRegisterMode = checkedId == R.id.modeRegisterBtn
            binding.authNameInput.visibility = if (isRegisterMode) View.VISIBLE else View.GONE
            binding.authSubmitBtn.text = if (isRegisterMode) "Create Account" else "Sign In"
        }

        binding.fillListenerBtn.setOnClickListener {
            binding.authEmailInput.setText("listener@livemusicmoment.app")
            binding.authPasswordInput.setText("ListenerPass123!")
        }

        binding.fillAdminBtn.setOnClickListener {
            binding.authEmailInput.setText("admin@livemusicmoment.app")
            binding.authPasswordInput.setText("AdminPass123!")
        }

        binding.guestModeBtn.setOnClickListener {
            repo.enterGuestMode { res ->
                res.onSuccess { user ->
                    dialog.dismiss()
                    Toast.makeText(context, "Entered Guest mode", Toast.LENGTH_SHORT).show()
                    onAuthenticated(user)
                }.onFailure { err ->
                    Toast.makeText(context, err.message ?: "Failed", Toast.LENGTH_SHORT).show()
                }
            }
        }

        binding.authSubmitBtn.setOnClickListener {
            val email = binding.authEmailInput.text.toString().trim()
            val password = binding.authPasswordInput.text.toString()
            val name = binding.authNameInput.text.toString().trim()

            if (email.isBlank() || password.length < 8) {
                Toast.makeText(context, "Enter valid email and 8+ character password", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            binding.authSubmitBtn.isEnabled = false
            if (isRegisterMode) {
                val safeName = if (name.length >= 2) name else email.substringBefore("@")
                repo.register(email, safeName, password) { res ->
                    binding.authSubmitBtn.isEnabled = true
                    res.onSuccess { user ->
                        dialog.dismiss()
                        Toast.makeText(context, "Welcome, ${user.displayName}", Toast.LENGTH_SHORT).show()
                        onAuthenticated(user)
                    }.onFailure { err ->
                        Toast.makeText(context, err.message ?: "Registration failed", Toast.LENGTH_SHORT).show()
                    }
                }
            } else {
                repo.login(email, password) { res ->
                    binding.authSubmitBtn.isEnabled = true
                    res.onSuccess { user ->
                        dialog.dismiss()
                        Toast.makeText(context, "Welcome, ${user.displayName}", Toast.LENGTH_SHORT).show()
                        onAuthenticated(user)
                    }.onFailure { err ->
                        Toast.makeText(context, err.message ?: "Invalid credentials", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }

        dialog.show()
    }
}

object LyricsDialog {
    fun show(context: Context, repo: MusicRepository, song: Song) {
        val binding = DialogLyricsBinding.inflate(LayoutInflater.from(context))
        binding.lyricsModalTitle.text = "${song.title} — Lyrics"
        binding.lyricsModalMeta.text = "Loading lyrics..."
        binding.lyricsModalBody.text = ""

        val dialog = MaterialAlertDialogBuilder(context)
            .setView(binding.root)
            .setPositiveButton("Close", null)
            .create()
        dialog.show()

        repo.fetchLyrics(song) { payload ->
            binding.lyricsModalMeta.text =
                "Source: ${payload.source} • Circuit: ${payload.circuitState}"
            binding.lyricsModalBody.text = payload.lines.joinToString("\n")
        }
    }
}
